using System.Globalization;
using System.Security.Cryptography;
using Microsoft.AspNetCore.Identity;
using RoomManagement.Business.Exceptions;

namespace RoomManagement.Business.Services;

internal static class RegistrationEmailOtpPolicy
{
    public static readonly TimeSpan Lifetime = TimeSpan.FromMinutes(3);
    public static readonly TimeSpan ResendDelay = TimeSpan.FromSeconds(30);

    public static string GenerateCode<TUser>(TUser user, string? previousHash, IPasswordHasher<TUser> hasher)
        where TUser : class
    {
        string code;
        do
        {
            code = RandomNumberGenerator.GetInt32(1_000_000).ToString("D6", CultureInfo.InvariantCulture);
        }
        while (!string.IsNullOrEmpty(previousHash) &&
            hasher.VerifyHashedPassword(user, previousHash, code) != PasswordVerificationResult.Failed);

        return code;
    }

    public static AppConflictException Cooldown() =>
        new("Vui lòng chờ 30 giây trước khi yêu cầu mã mới.", "EMAIL_OTP_COOLDOWN");
}
