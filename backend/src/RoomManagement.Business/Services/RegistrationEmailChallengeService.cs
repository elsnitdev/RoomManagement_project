using Microsoft.AspNetCore.Identity;
using RoomManagement.Business.Exceptions;
using RoomManagement.Business.Interfaces;
using RoomManagement.Business.Validators;
using RoomManagement.Domain.Entities;

namespace RoomManagement.Business.Services;

public sealed record RegistrationEmailChallengeReceipt(
    Guid ChallengeId, DateTimeOffset ResendAvailableAt, DateTimeOffset ExpiresAt, DateTimeOffset ServerTime);

public sealed class RegistrationEmailChallengeService(
    IRegistrationEmailChallengeStore store, IEmailOtpSender sender, TimeProvider clock)
{
    public const string ConflictCode = "REGISTRATION_CONFLICT";
    public const string ConflictMessage =
        "Thông tin này đã được dùng để đăng ký. Nếu bạn cho rằng có nhầm lẫn, vui lòng liên hệ hỗ trợ.";

    private const int MaxAttempts = 5;
    private readonly PasswordHasher<RegistrationEmailChallenge> hasher = new();

    public async Task<RegistrationEmailChallengeReceipt?> SendAsync(string email, string role, CancellationToken ct)
    {
        UserAccountRules.EnsureValidEmail(email);
        email = email.Trim();
        var normalizedEmail = email.ToUpperInvariant();
        await store.PruneAsync(clock.GetUtcNow().UtcDateTime.AddDays(-1), ct);
        var challenge = await store.FindAsync(normalizedEmail, role, ct);
        var now = clock.GetUtcNow();
        if (challenge is null)
        {
            challenge = new RegistrationEmailChallenge { NormalizedEmail = normalizedEmail, Role = role };
            store.Add(challenge);
        }
        else if (challenge.IssuedAt + RegistrationEmailOtpPolicy.ResendDelay > now.UtcDateTime)
        {
            throw RegistrationEmailOtpPolicy.Cooldown();
        }

        var code = RegistrationEmailOtpPolicy.GenerateCode(challenge, challenge.CodeHash, hasher);
        challenge.Id = Guid.NewGuid();
        challenge.CodeHash = hasher.HashPassword(challenge, code);
        challenge.IssuedAt = now.UtcDateTime;
        challenge.IsSent = false;
        challenge.Attempts = 0;
        challenge.ConsumedAt = null;
        if (!await store.TrySaveAsync(ct)) throw RegistrationEmailOtpPolicy.Cooldown();

        if (!await sender.SendAsync(email, code, RegistrationEmailOtpPolicy.Lifetime, ct)) return null;
        challenge.IsSent = true;
        if (!await store.TrySaveAsync(ct)) throw RegistrationEmailOtpPolicy.Cooldown();
        return new RegistrationEmailChallengeReceipt(challenge.Id, now + RegistrationEmailOtpPolicy.ResendDelay,
            now + RegistrationEmailOtpPolicy.Lifetime, clock.GetUtcNow());
    }

    public async Task<T> RegisterAsync<T>(string email, string role, Guid challengeId, string code,
        Func<DateTime, Task<T>> register, CancellationToken ct)
    {
        var challenge = await store.FindAsync(email.Trim().ToUpperInvariant(), role, ct);
        var now = clock.GetUtcNow().UtcDateTime;
        if (challenge is null || challenge.Id != challengeId || !challenge.IsSent ||
            challenge.ConsumedAt is not null || challenge.Attempts >= MaxAttempts ||
            challenge.IssuedAt + RegistrationEmailOtpPolicy.Lifetime <= now)
            throw new AppValidationException("Mã xác minh không còn hiệu lực. Vui lòng yêu cầu mã mới.", "EMAIL_OTP_EXPIRED");

        if (hasher.VerifyHashedPassword(challenge, challenge.CodeHash, code) == PasswordVerificationResult.Failed)
        {
            challenge.Attempts++;
            if (!await store.TrySaveAsync(ct))
                throw new AppConflictException("Mã vừa thay đổi. Vui lòng thử lại.", "EMAIL_VERIFICATION_CHANGED");
            throw new AppValidationException("Mã xác minh không đúng.", "EMAIL_OTP_INVALID");
        }

        challenge.ConsumedAt = now;
        challenge.CodeHash = string.Empty;
        try
        {
            return await store.RegisterAsync(() => register(now), ct);
        }
        catch (AppConflictException)
        {
            throw new AppConflictException(ConflictMessage, ConflictCode);
        }
    }

}
