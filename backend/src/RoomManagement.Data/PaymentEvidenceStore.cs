using Microsoft.Data.SqlClient;
using Microsoft.EntityFrameworkCore;
using RoomManagement.Business.Errors;
using RoomManagement.Business.Interfaces;
using RoomManagement.Business.Services;
using RoomManagement.Domain;
using RoomManagement.Domain.Entities;
using RoomManagement.Domain.Enums;

namespace RoomManagement.Data;

public sealed class PaymentEvidenceStore(RoomManagementDbContext db) : IPaymentEvidenceStore
{
    public Task<bool> OwnsPaymentAsync(Guid paymentId, string ownerId, bool confirmedOnly, CancellationToken ct) =>
        (from payment in db.Payments.AsNoTracking()
         join invoice in InvoiceAccessQueries.OwnedInvoices(db, ownerId).AsNoTracking() on payment.InvoiceId equals invoice.Id
         where payment.Id == paymentId && (!confirmedOnly || payment.Status == PaymentStatus.Success)
         select payment.Id).AnyAsync(ct);

    public Task<bool> TenantOwnsPaymentAsync(Guid paymentId, string tenantUserId, CancellationToken ct) =>
        (from payment in db.Payments.AsNoTracking()
         join invoice in InvoiceAccessQueries.TenantInvoices(db, tenantUserId) on payment.InvoiceId equals invoice.Id
         where payment.Id == paymentId && payment.SubmittedByUserId == tenantUserId
         select payment.Id).AnyAsync(ct);

    public Task<bool> TenantCanViewPaymentAsync(Guid paymentId, string tenantUserId, CancellationToken ct) =>
        (from payment in db.Payments.AsNoTracking()
         join invoice in InvoiceAccessQueries.TenantInvoices(db, tenantUserId) on payment.InvoiceId equals invoice.Id
         where payment.Id == paymentId &&
             (payment.SubmittedByUserId == tenantUserId ||
              payment.SubmittedByUserId == null ||
              db.Users.Any(u => u.Id == payment.SubmittedByUserId &&
                  (u.Role == UserRoles.Landlord || u.Role == UserRoles.Manager)))
         select payment.Id).AnyAsync(ct);

    public async Task<IReadOnlyList<PaymentEvidence>> ListAsync(Guid paymentId, CancellationToken ct) =>
        await db.PaymentEvidence.AsNoTracking().Where(x => x.PaymentId == paymentId)
            .OrderBy(x => x.CreatedAt).ThenBy(x => x.Id).ToListAsync(ct);

    public Task<PaymentEvidence?> GetAsync(Guid id, CancellationToken ct) =>
        db.PaymentEvidence.AsNoTracking().SingleOrDefaultAsync(x => x.Id == id, ct);

    public async Task<PaymentEvidence> AddOrGetAsync(PaymentEvidence evidence, CancellationToken ct)
    {
        var invoiceId = await db.Payments.Where(x => x.Id == evidence.PaymentId)
            .Select(x => x.InvoiceId).SingleAsync(ct);
        await using var transaction = await db.Database.BeginTransactionAsync(ct);
        await InvoiceTransactionLock.AcquireAsync(db, invoiceId, ct);

        var previous = await GetAsync(evidence.Id, ct);
        if (previous is not null) return previous;
        if (await db.PaymentEvidence.CountAsync(x => x.PaymentId == evidence.PaymentId, ct) >= PaymentEvidenceService.MaxImages)
            throw new BusinessException(BusinessErrorType.Validation,
                "EVIDENCE_LIMIT", "Mỗi giao dịch chỉ được lưu tối đa 4 ảnh minh chứng.");

        db.PaymentEvidence.Add(evidence);
        try { await db.SaveChangesAsync(ct); }
        catch (DbUpdateException ex) when (ex.InnerException is SqlException { Number: 2601 or 2627 })
        {
            db.Entry(evidence).State = EntityState.Detached;
            var existing = await GetAsync(evidence.Id, ct);
            if (existing is null) throw;
            return existing;
        }
        await transaction.CommitAsync(CancellationToken.None);
        return evidence;
    }
}
