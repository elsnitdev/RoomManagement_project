namespace RoomManagement.Domain.Entities;

public sealed class RegistrationEmailChallenge
{
    public string NormalizedEmail { get; set; } = null!;
    public string Role { get; set; } = null!;
    public Guid Id { get; set; }
    public string CodeHash { get; set; } = null!;
    public DateTime IssuedAt { get; set; }
    public bool IsSent { get; set; }
    public int Attempts { get; set; }
    public DateTime? ConsumedAt { get; set; }
    public byte[] Version { get; set; } = [];
}
