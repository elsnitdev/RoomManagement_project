using System.Net;
using RoomManagement.Business.Interfaces;

namespace RoomManagement.API.Infrastructure;

public sealed class SendGridOtpSender(SendGridEmailClient emailClient, ILogger<SendGridOtpSender> logger) : IEmailOtpSender
{
    public async Task<bool> SendAsync(string email, string code, TimeSpan lifetime, CancellationToken cancellationToken)
    {
        if (!emailClient.IsConfigured)
        {
            logger.LogWarning("SendGrid is not configured for email verification.");
            return false;
        }

        try
        {
            var status = await emailClient.SendAsync(email, "Mã xác minh email Nhà Trọ Xanh",
                $"Mã xác minh email của bạn là {code}. Mã có hiệu lực trong {(int)lifetime.TotalMinutes} phút. " +
                "Nếu bạn không đăng ký tài khoản, hãy bỏ qua email này.", cancellationToken);
            if (status == HttpStatusCode.Accepted) return true;
            logger.LogWarning("SendGrid rejected a verification email with HTTP {StatusCode}.", (int)status);
        }
        catch (Exception ex) when ((ex is HttpRequestException or OperationCanceledException) && !cancellationToken.IsCancellationRequested)
        {
            logger.LogWarning("SendGrid verification email delivery failed ({ErrorType}).", ex.GetType().Name);
        }
        return false;
    }
}
