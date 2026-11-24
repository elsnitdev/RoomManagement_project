using RoomManagement.Domain.Entities;

namespace RoomManagement.Business.Interfaces;

public interface IRegistrationEmailChallengeStore
{
    Task<RegistrationEmailChallenge?> FindAsync(string normalizedEmail, string role, CancellationToken ct);
    Task PruneAsync(DateTime cutoff, CancellationToken ct);
    void Add(RegistrationEmailChallenge challenge);
    Task<bool> TrySaveAsync(CancellationToken ct);
    Task<T> RegisterAsync<T>(Func<Task<T>> register, CancellationToken ct);
}
