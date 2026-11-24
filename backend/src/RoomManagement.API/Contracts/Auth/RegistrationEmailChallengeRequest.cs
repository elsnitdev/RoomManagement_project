using System.ComponentModel.DataAnnotations;

namespace RoomManagement.API.Contracts.Auth;

public sealed class RegistrationEmailChallengeRequest
{
    [Required, EmailAddress, StringLength(256)]
    public string Email { get; init; } = string.Empty;

    [Required, RegularExpression("^(Landlord|Tenant)$")]
    public string Role { get; init; } = string.Empty;
}

public abstract class VerifiedRegistrationRequest
{
    [Required]
    public Guid? ChallengeId { get; init; }

    [Required, RegularExpression("^[0-9]{6}$", ErrorMessage = "Mã xác minh phải gồm 6 chữ số.")]
    public string Code { get; init; } = string.Empty;
}
