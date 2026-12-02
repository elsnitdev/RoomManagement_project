using Microsoft.AspNetCore.Identity;
using RoomManagement.Business.DTOs.Users;
using RoomManagement.Business.Errors;
using RoomManagement.Business.Exceptions;
using RoomManagement.Business.Interfaces;
using RoomManagement.Business.Mappings;
using RoomManagement.Business.Validators;
using RoomManagement.Domain;
using RoomManagement.Domain.Constants;
using RoomManagement.Domain.Entities;

namespace RoomManagement.Business.Services;

public sealed record PasswordOtpReceipt(
    Guid ChallengeId,
    string MaskedEmail,
    DateTimeOffset ResendAvailableAt,
    DateTimeOffset ExpiresAt,
    DateTimeOffset ServerTime);

public sealed class PasswordOtpService(
    IUserStore userStore,
    IPasswordEmailChallengeStore challengeStore,
    IEmailOtpSender emailOtpSender,
    IPasswordHasher<AppUser> userPasswordHasher,
    TimeProvider clock)
{
    private const int MinimumPasswordLength = 6;
    private const int MaxAttempts = 5;
    private readonly PasswordHasher<PasswordEmailChallenge> challengeHasher = new();

    public async Task<PasswordOtpReceipt?> RequestChangePasswordOtpAsync(string userId, CancellationToken ct)
    {
        if (string.IsNullOrWhiteSpace(userId))
            throw new BusinessException(BusinessErrorType.Validation, "VALIDATION_ERROR", "Người dùng không hợp lệ.");

        var user = await userStore.FindByIdAsNoTrackingAsync(userId, ct);
        if (user is null || !await CanSignInAsync(user, ct))
            throw new BusinessException(BusinessErrorType.InvalidOperation, "USER_UNAVAILABLE", "Tài khoản không tồn tại hoặc đã ngừng hoạt động.");

        if (user.MustChangePassword)
            throw new BusinessRuleException(
                "Tài khoản đang ở bước đổi mật khẩu lần đầu nên không yêu cầu mã OTP email.",
                "MUST_CHANGE_PASSWORD_NO_OTP");

        if (string.IsNullOrWhiteSpace(user.Email))
            throw new BusinessRuleException(
                "Tài khoản chưa có địa chỉ email để nhận mã OTP. Vui lòng cập nhật email trước.",
                "EMAIL_REQUIRED_FOR_OTP");

        return await SendChallengeAsync(user.Id, user.Email, PasswordOtpPurposes.ChangePassword, ct);
    }

    public async Task<PasswordOtpReceipt?> RequestForgotPasswordOtpAsync(string email, CancellationToken ct)
    {
        UserAccountRules.EnsureValidEmail(email);
        var trimmedEmail = email.Trim();
        var normalizedEmail = trimmedEmail.ToUpperInvariant();
        var user = await userStore.FindByNormalizedEmailAsync(normalizedEmail, ct);

        if (user is null || !await CanSignInAsync(user, ct))
        {
            // Return a consistent synthetic receipt so callers cannot enumerate registered emails.
            var now = clock.GetUtcNow();
            return new PasswordOtpReceipt(
                Guid.NewGuid(),
                MaskEmail(trimmedEmail),
                now + RegistrationEmailOtpPolicy.ResendDelay,
                now + RegistrationEmailOtpPolicy.Lifetime,
                now);
        }

        return await SendChallengeAsync(user.Id, trimmedEmail, PasswordOtpPurposes.ForgotPassword, ct);
    }

    public async Task<T> VerifyAndConsumeForChangePasswordAsync<T>(
        string userId,
        Guid? challengeId,
        string? otpCode,
        Func<Task<T>> onVerified,
        CancellationToken ct)
    {
        if (challengeId is null || challengeId == Guid.Empty || string.IsNullOrWhiteSpace(otpCode))
            throw new AppValidationException("Vui lòng nhập mã xác minh OTP đã gửi qua email.", "EMAIL_OTP_REQUIRED");

        var challenge = await challengeStore.FindAsync(userId, PasswordOtpPurposes.ChangePassword, ct);
        await ValidateAndConsumeChallengeAsync(challenge, challengeId.Value, otpCode, ct);
        return await challengeStore.ConsumeAndExecuteAsync(onVerified, ct);
    }

    public async Task<UserDto> ResetPasswordWithOtpAsync(
        string email,
        Guid challengeId,
        string otpCode,
        string newPassword,
        string confirmPassword,
        CancellationToken ct)
    {
        UserAccountRules.EnsureValidEmail(email);
        if (string.IsNullOrWhiteSpace(otpCode))
            throw new AppValidationException("Vui lòng nhập mã xác minh OTP.", "EMAIL_OTP_REQUIRED");
        if (string.IsNullOrWhiteSpace(newPassword) || newPassword.Length < MinimumPasswordLength)
            throw new AppValidationException($"Mật khẩu mới phải có ít nhất {MinimumPasswordLength} ký tự.", "NEW_PASSWORD_TOO_SHORT");
        if (newPassword != confirmPassword)
            throw new AppValidationException("Mật khẩu xác nhận không khớp.", "PASSWORD_CONFIRM_MISMATCH");

        var normalizedEmail = email.Trim().ToUpperInvariant();
        var challenge = await challengeStore.FindByEmailAsync(normalizedEmail, PasswordOtpPurposes.ForgotPassword, ct);
        await ValidateAndConsumeChallengeAsync(challenge, challengeId, otpCode, ct);

        var user = await userStore.FindByIdAsync(challenge!.UserId, ct);
        if (user is null || !await CanSignInAsync(user, ct))
            throw new BusinessException(BusinessErrorType.InvalidOperation, "USER_UNAVAILABLE", "Tài khoản không tồn tại hoặc đã ngừng hoạt động.");

        return await challengeStore.ConsumeAndExecuteAsync(async () =>
        {
            user.PasswordHash = userPasswordHasher.HashPassword(user, newPassword);
            user.MustChangePassword = false;
            await userStore.SaveChangesAsync(ct);
            return user.ToUserDto();
        }, ct);
    }

    private async Task<PasswordOtpReceipt?> SendChallengeAsync(string userId, string email, string purpose, CancellationToken ct)
    {
        UserAccountRules.EnsureValidEmail(email);
        var trimmedEmail = email.Trim();
        var normalizedEmail = trimmedEmail.ToUpperInvariant();
        var now = clock.GetUtcNow();

        await challengeStore.PruneAsync(now.UtcDateTime.AddDays(-1), ct);
        var challenge = await challengeStore.FindAsync(userId, purpose, ct);
        if (challenge is null)
        {
            challenge = new PasswordEmailChallenge
            {
                UserId = userId,
                Purpose = purpose,
                NormalizedEmail = normalizedEmail,
            };
            challengeStore.Add(challenge);
        }
        else if (challenge.IssuedAt + RegistrationEmailOtpPolicy.ResendDelay > now.UtcDateTime)
        {
            throw RegistrationEmailOtpPolicy.Cooldown();
        }

        var code = RegistrationEmailOtpPolicy.GenerateCode(challenge, challenge.CodeHash, challengeHasher);
        challenge.Id = Guid.NewGuid();
        challenge.NormalizedEmail = normalizedEmail;
        challenge.CodeHash = challengeHasher.HashPassword(challenge, code);
        challenge.IssuedAt = now.UtcDateTime;
        challenge.IsSent = false;
        challenge.Attempts = 0;
        challenge.ConsumedAt = null;
        if (!await challengeStore.TrySaveAsync(ct))
            throw RegistrationEmailOtpPolicy.Cooldown();

        if (!await emailOtpSender.SendAsync(trimmedEmail, code, RegistrationEmailOtpPolicy.Lifetime, purpose, ct))
            return null;

        challenge.IsSent = true;
        if (!await challengeStore.TrySaveAsync(ct))
            throw RegistrationEmailOtpPolicy.Cooldown();

        return new PasswordOtpReceipt(
            challenge.Id,
            MaskEmail(trimmedEmail),
            now + RegistrationEmailOtpPolicy.ResendDelay,
            now + RegistrationEmailOtpPolicy.Lifetime,
            clock.GetUtcNow());
    }

    private async Task ValidateAndConsumeChallengeAsync(
        PasswordEmailChallenge? challenge,
        Guid challengeId,
        string otpCode,
        CancellationToken ct)
    {
        var now = clock.GetUtcNow().UtcDateTime;
        if (challenge is null || challenge.Id != challengeId || !challenge.IsSent ||
            challenge.ConsumedAt is not null || challenge.Attempts >= MaxAttempts ||
            challenge.IssuedAt + RegistrationEmailOtpPolicy.Lifetime <= now)
        {
            throw new AppValidationException("Mã xác minh không còn hiệu lực. Vui lòng yêu cầu mã mới.", "EMAIL_OTP_EXPIRED");
        }

        var normalizedCode = otpCode.Replace("-", string.Empty, StringComparison.Ordinal).Trim();
        if (challengeHasher.VerifyHashedPassword(challenge, challenge.CodeHash, normalizedCode) == PasswordVerificationResult.Failed)
        {
            challenge.Attempts++;
            if (!await challengeStore.TrySaveAsync(ct))
                throw new AppConflictException("Mã vừa thay đổi. Vui lòng thử lại.", "EMAIL_VERIFICATION_CHANGED");
            throw new AppValidationException("Mã xác minh không đúng.", "EMAIL_OTP_INVALID");
        }

        challenge.ConsumedAt = now;
        challenge.CodeHash = string.Empty;
    }

    private async Task<bool> CanSignInAsync(AppUser user, CancellationToken ct)
    {
        if (!user.IsActive || user.DeletedAt is not null || user.ApprovalStatus != ApprovalStatuses.Approved)
            return false;

        if (user.Role is UserRoles.Admin or UserRoles.Landlord or UserRoles.Tenant)
            return true;

        if (user.Role == UserRoles.Manager && !string.IsNullOrWhiteSpace(user.LandlordUserId))
        {
            var landlord = await userStore.FindByIdAsNoTrackingAsync(user.LandlordUserId, ct);
            return landlord is not null
                && landlord.IsActive
                && landlord.DeletedAt is null
                && landlord.ApprovalStatus == ApprovalStatuses.Approved
                && landlord.Role == UserRoles.Landlord;
        }

        return false;
    }

    private static string MaskEmail(string email)
    {
        var atIndex = email.IndexOf('@');
        if (atIndex <= 1) return email;
        var local = email[..atIndex];
        var domain = email[atIndex..];
        var visible = local.Length <= 2 ? local[..1] : local[..2];
        return $"{visible}***{domain}";
    }
}
