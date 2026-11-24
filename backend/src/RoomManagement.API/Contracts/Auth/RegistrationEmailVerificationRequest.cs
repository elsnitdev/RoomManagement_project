using System.ComponentModel.DataAnnotations;

namespace RoomManagement.API.Contracts.Auth;

public class RegistrationEmailVerificationRequest
{
    [Required, EmailAddress, StringLength(256)]
    public string Email { get; init; } = string.Empty;

    [Required]
    public string Password { get; init; } = string.Empty;
}

public sealed class ConfirmRegistrationEmailRequest : RegistrationEmailVerificationRequest
{
    [Required, RegularExpression("^[0-9]{6}$", ErrorMessage = "Mã xác minh phải gồm 6 chữ số.")]
    public string Code { get; init; } = string.Empty;
}
