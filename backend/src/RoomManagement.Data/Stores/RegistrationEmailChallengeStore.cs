using System.Data;
using Microsoft.Data.SqlClient;
using Microsoft.EntityFrameworkCore;
using RoomManagement.Business.Exceptions;
using RoomManagement.Business.Interfaces;
using RoomManagement.Domain.Entities;

namespace RoomManagement.Data.Stores;

public sealed class RegistrationEmailChallengeStore(RoomManagementDbContext db) : IRegistrationEmailChallengeStore
{
    public Task<RegistrationEmailChallenge?> FindAsync(string normalizedEmail, string role, CancellationToken ct) =>
        db.Set<RegistrationEmailChallenge>().SingleOrDefaultAsync(c => c.NormalizedEmail == normalizedEmail && c.Role == role, ct);

    public async Task PruneAsync(DateTime cutoff, CancellationToken ct) =>
        await db.Set<RegistrationEmailChallenge>().Where(c => c.IssuedAt < cutoff).ExecuteDeleteAsync(ct);

    public void Add(RegistrationEmailChallenge challenge) => db.Add(challenge);

    public async Task<bool> TrySaveAsync(CancellationToken ct)
    {
        try
        {
            await db.SaveChangesAsync(ct);
            return true;
        }
        catch (DbUpdateConcurrencyException) { return false; }
        catch (DbUpdateException ex) when (ex.InnerException is SqlException { Number: 2601 or 2627 }) { return false; }
    }

    public async Task<T> RegisterAsync<T>(Func<Task<T>> register, CancellationToken ct)
    {
        try
        {
            await using var transaction = await db.Database.BeginTransactionAsync(IsolationLevel.Serializable, ct);
            // Claim the OTP with its row version inside the transaction before creating any user data.
            await db.SaveChangesAsync(ct);
            var result = await register();
            await transaction.CommitAsync(ct);
            return result;
        }
        catch (DbUpdateConcurrencyException) { throw Conflict(); }
        catch (Exception ex) when (ex.GetBaseException() is SqlException { Number: 2601 or 2627 or 1205 })
        {
            // EF's SQL Server execution strategy can wrap a deadlock before it reaches the store.
            throw Conflict();
        }
    }

    private static AppConflictException Conflict() =>
        new("Hồ sơ đăng ký vừa thay đổi.");
}
