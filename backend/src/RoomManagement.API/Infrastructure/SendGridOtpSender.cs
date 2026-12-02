using System.Net;
using RoomManagement.Business.Interfaces;
using RoomManagement.Domain.Constants;

namespace RoomManagement.API.Infrastructure;

public sealed class SendGridOtpSender(SendGridEmailClient emailClient, ILogger<SendGridOtpSender> logger) : IEmailOtpSender
{
    public Task<bool> SendAsync(string email, string code, TimeSpan lifetime, CancellationToken cancellationToken)
        => SendAsync(email, code, lifetime, "Registration", cancellationToken);

    public async Task<bool> SendAsync(string email, string code, TimeSpan lifetime, string purpose, CancellationToken cancellationToken)
    {
        if (!emailClient.IsConfigured)
        {
            logger.LogWarning("SendGrid is not configured for email verification.");
            return false;
        }

        var (subject, body) = BuildMessage(code, lifetime, purpose);

        try
        {
            var status = await emailClient.SendAsync(email, subject, body, cancellationToken);
            if (status == HttpStatusCode.Accepted) return true;
            logger.LogWarning("SendGrid rejected a verification email with HTTP {StatusCode}.", (int)status);
        }
        catch (Exception ex) when ((ex is HttpRequestException or OperationCanceledException) && !cancellationToken.IsCancellationRequested)
        {
            logger.LogWarning("SendGrid verification email delivery failed ({ErrorType}).", ex.GetType().Name);
        }
        return false;
    }

    private static (string Subject, string Body) BuildMessage(string code, TimeSpan lifetime, string purpose)
    {
        var minutes = Math.Max(1, (int)lifetime.TotalMinutes);
        return purpose switch
        {
            PasswordOtpPurposes.ChangePassword => (
                "Mã xác minh đổi mật khẩu Nhà Trọ Xanh",
                $"Mã xác minh đổi mật khẩu của bạn là {code}. Mã có hiệu lực trong {minutes} phút. " +
                "Nếu bạn không yêu cầu đổi mật khẩu, hãy bỏ qua email này và kiểm tra bảo mật tài khoản."
            ),
            PasswordOtpPurposes.ForgotPassword => (
                "Mã xác minh đặt lại mật khẩu Nhà Trọ Xanh",
                $"Mã xác minh đặt lại mật khẩu của bạn là {code}. Mã có hiệu lực trong {minutes} phút. " +
                "Nếu bạn không yêu cầu đặt lại mật khẩu, hãy bỏ qua email này."
            ),
            _ => (
                "Mã xác minh email Nhà Trọ Xanh",
                $"Mã xác minh email của bạn là {code}. Mã có hiệu lực trong {minutes} phút. " +
                "Nếu bạn không đăng ký tài khoản, hãy bỏ qua email này."
            )
        };
    }
}
