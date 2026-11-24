namespace RoomManagement.Business.Interfaces;

public interface IEmailOtpSender
{
    Task<bool> SendAsync(string email, string code, TimeSpan lifetime, CancellationToken cancellationToken);
}
