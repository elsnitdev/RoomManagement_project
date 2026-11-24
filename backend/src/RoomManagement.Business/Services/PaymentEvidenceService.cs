using System.Security.Cryptography;
using RoomManagement.Business.Errors;
using RoomManagement.Business.Interfaces;
using RoomManagement.Domain.Entities;

namespace RoomManagement.Business.Services;

public sealed class PaymentEvidenceService(ICurrentLandlord current, ILandlordStore landlords,
    IPaymentEvidenceStore evidence, IObjectStorage storage)
{
    public const long MaxFileBytes = 10 * 1024 * 1024;
    public const int MaxImages = 4;

    private async Task<string> AuthorizeAsync(Guid paymentId, string? tenantUserId, bool upload, CancellationToken ct)
    {
        if (tenantUserId is not null)
        {
            if (!string.IsNullOrWhiteSpace(tenantUserId) &&
                await evidence.TenantOwnsPaymentAsync(paymentId, tenantUserId, ct))
                return tenantUserId;
            throw PaymentNotFound();
        }

        var context = await OperatorAccessGuard.RequireOperatorAsync(current, landlords, ct);
        if (paymentId == Guid.Empty ||
            !await landlords.HasPaymentAccessAsync(context.ActorUserId, paymentId, ct) ||
            !await evidence.OwnsPaymentAsync(paymentId, context.OwnerLandlordUserId, upload, ct))
            throw PaymentNotFound();
        return context.OwnerLandlordUserId;
    }

    public async Task<IReadOnlyList<PaymentEvidence>> ListAsync(Guid paymentId, CancellationToken ct, string? tenantUserId = null)
    {
        await AuthorizeAsync(paymentId, tenantUserId, upload: false, ct);
        var images = await evidence.ListAsync(paymentId, ct);
        return tenantUserId is null ? images : images.Where(x => x.UploadedByUserId == tenantUserId).ToList();
    }

    public async Task<PaymentEvidence> UploadAsync(Guid paymentId, Guid imageId, string fileName,
        long length, Stream stream, CancellationToken ct, string? tenantUserId = null)
    {
        var uploader = await AuthorizeAsync(paymentId, tenantUserId, upload: true, ct);
        if (imageId == Guid.Empty || length <= 0 || length > MaxFileBytes)
            throw new BusinessException(BusinessErrorType.Validation, "EVIDENCE_INVALID", "Ảnh phải có dung lượng từ 1 byte đến 10 MiB.");
        using var content = new MemoryStream();
        var buffer = new byte[81920];
        int read;
        while ((read = await stream.ReadAsync(buffer, ct)) > 0)
        {
            if (content.Length + read > MaxFileBytes || content.Length + read > length)
                throw new BusinessException(BusinessErrorType.Validation, "EVIDENCE_INVALID", "Dung lượng ảnh không hợp lệ.");
            await content.WriteAsync(buffer.AsMemory(0, read), ct);
        }
        if (content.Length != length || content.Length > MaxFileBytes)
            throw new BusinessException(BusinessErrorType.Validation, "EVIDENCE_INVALID", "Dung lượng ảnh không hợp lệ.");
        var bytes = content.ToArray();
        var mime = bytes.Length >= 3 && bytes[0] == 0xff && bytes[1] == 0xd8 && bytes[2] == 0xff ? "image/jpeg"
            : bytes.Length >= 8 && bytes.AsSpan(0, 8).SequenceEqual(new byte[] { 137, 80, 78, 71, 13, 10, 26, 10 }) ? "image/png"
            : bytes.Length >= 12 && bytes.AsSpan(0, 4).SequenceEqual("RIFF"u8) && bytes.AsSpan(8, 4).SequenceEqual("WEBP"u8) ? "image/webp" : null;
        if (mime is null)
            throw new BusinessException(BusinessErrorType.Validation, "EVIDENCE_FORMAT_INVALID", "Chỉ hỗ trợ ảnh JPEG, PNG hoặc WebP.");
        var hash = Convert.ToHexString(SHA256.HashData(bytes));
        var existing = await evidence.GetAsync(imageId, ct);
        if (existing is not null) return VerifyRetry(existing, paymentId, uploader, hash);
        var suffix = mime == "image/jpeg" ? "jpg" : mime == "image/png" ? "png" : "webp";
        var scope = tenantUserId is null ? "landlords" : "tenants";
        var blobName = $"{scope}/{uploader}/payments/{paymentId}/{Guid.NewGuid():N}.{suffix}";
        var cleanName = Path.GetFileName(fileName.Replace('\\', '/'));
        if (string.IsNullOrWhiteSpace(cleanName)) cleanName = $"evidence.{suffix}";
        if (cleanName.Length > 255) cleanName = cleanName[..255];
        var image = new PaymentEvidence { Id = imageId, PaymentId = paymentId, BlobName = blobName,
            OriginalFileName = cleanName, ContentType = mime, SizeBytes = length, Sha256 = hash,
            UploadedByUserId = uploader, CreatedAt = DateTime.UtcNow };
        content.Position = 0;
        try
        {
            await storage.UploadAsync(blobName, content, mime, ct);
            var result = await evidence.AddOrGetAsync(image, ct);
            if (result.BlobName != blobName)
            {
                var retry = VerifyRetry(result, paymentId, uploader, hash);
                try { await storage.DeleteAsync(blobName, CancellationToken.None); } catch { }
                return retry;
            }
            return result;
        }
        catch { try { await storage.DeleteAsync(blobName, CancellationToken.None); } catch { } throw; }
    }

    public async Task<(PaymentEvidence Image, Stream Content)> OpenAsync(Guid paymentId, Guid imageId, CancellationToken ct,
        string? tenantUserId = null)
    {
        await AuthorizeAsync(paymentId, tenantUserId, upload: false, ct);
        var image = await evidence.GetAsync(imageId, ct);
        if (image is null || image.PaymentId != paymentId ||
            (tenantUserId is not null && image.UploadedByUserId != tenantUserId))
            throw new BusinessException(BusinessErrorType.NotFound, "EVIDENCE_NOT_FOUND", "Không tìm thấy ảnh bằng chứng.");
        return (image, await storage.OpenReadAsync(image.BlobName, ct));
    }

    private static BusinessException PaymentNotFound() =>
        new(BusinessErrorType.NotFound, "PAYMENT_NOT_FOUND", "Không tìm thấy khoản thanh toán.");

    private static PaymentEvidence VerifyRetry(PaymentEvidence existing, Guid paymentId, string uploader, string hash) =>
        existing.PaymentId == paymentId && existing.UploadedByUserId == uploader && existing.Sha256 == hash ? existing
        : throw new BusinessException(BusinessErrorType.Conflict, "EVIDENCE_ID_CONFLICT", "Mã ảnh đã được sử dụng cho ảnh khác.");
}
