using RoomManagement.Domain.Entities;

namespace RoomManagement.Business.Interfaces;

public interface IPasswordEmailChallengeStore
{
    Task<PasswordEmailChallenge?> FindAsync(string userId, string purpose, CancellationToken ct);
    Task<PasswordEmailChallenge?> FindByEmailAsync(string normalizedEmail, string purpose, CancellationToken ct);
    Task PruneAsync(DateTime cutoff, CancellationToken ct);
    void Add(PasswordEmailChallenge challenge);
    Task<bool> TrySaveAsync(CancellationToken ct);
    Task<T> ConsumeAndExecuteAsync<T>(Func<Task<T>> action, CancellationToken ct);
}
