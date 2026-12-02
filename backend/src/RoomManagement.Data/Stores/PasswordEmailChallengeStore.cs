using System.Data;
using Microsoft.Data.SqlClient;
using Microsoft.EntityFrameworkCore;
using RoomManagement.Business.Exceptions;
using RoomManagement.Business.Interfaces;
using RoomManagement.Domain.Entities;

namespace RoomManagement.Data.Stores;

public sealed class PasswordEmailChallengeStore(RoomManagementDbContext db) : IPasswordEmailChallengeStore
{
    public Task<PasswordEmailChallenge?> FindAsync(string userId, string purpose, CancellationToken ct) =>
        db.Set<PasswordEmailChallenge>()
            .SingleOrDefaultAsync(c => c.UserId == userId && c.Purpose == purpose, ct);

    public Task<PasswordEmailChallenge?> FindByEmailAsync(string normalizedEmail, string purpose, CancellationToken ct) =>
        db.Set<PasswordEmailChallenge>()
            .OrderByDescending(c => c.IssuedAt)
            .FirstOrDefaultAsync(c => c.NormalizedEmail == normalizedEmail && c.Purpose == purpose, ct);

    public async Task PruneAsync(DateTime cutoff, CancellationToken ct) =>
        await db.Set<PasswordEmailChallenge>()
            .Where(c => c.IssuedAt < cutoff)
            .ExecuteDeleteAsync(ct);

    public void Add(PasswordEmailChallenge challenge) => db.Add(challenge);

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

    public async Task<T> ConsumeAndExecuteAsync<T>(Func<Task<T>> action, CancellationToken ct)
    {
        try
        {
            await using var transaction = await db.Database.BeginTransactionAsync(IsolationLevel.Serializable, ct);
            await db.SaveChangesAsync(ct);
            var result = await action();
            await transaction.CommitAsync(ct);
            return result;
        }
        catch (DbUpdateConcurrencyException) { throw Conflict(); }
        catch (Exception ex) when (ex.GetBaseException() is SqlException { Number: 2601 or 2627 or 1205 })
        {
            throw Conflict();
        }
    }

    private static AppConflictException Conflict() =>
        new("Mã xác minh vừa thay đổi. Vui lòng thử lại.", "EMAIL_VERIFICATION_CHANGED");
}
