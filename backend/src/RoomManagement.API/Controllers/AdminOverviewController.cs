using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using RoomManagement.Data;
using RoomManagement.Domain;
using RoomManagement.Domain.Constants;
using RoomManagement.Domain.Enums;

namespace RoomManagement.API.Controllers;

[ApiController]
[Authorize(Roles = UserRoles.Admin)]
[Route("api/admin/overview")]
[ResponseCache(NoStore = true, Location = ResponseCacheLocation.None)]
public sealed class AdminOverviewController(RoomManagementDbContext db) : ControllerBase
{
    [HttpGet]
    public async Task<IActionResult> GetOverview(CancellationToken ct)
    {
        var activeUsersQuery = db.Users.AsNoTracking().Where(u => u.DeletedAt == null && u.Role != UserRoles.Admin);

        var userStats = await activeUsersQuery
            .GroupBy(u => 1)
            .Select(g => new
            {
                TotalUsers = g.Count(),
                ActiveUsers = g.Count(u => u.IsActive),
                LockedUsers = g.Count(u => !u.IsActive),
                LandlordUsers = g.Count(u => u.Role == UserRoles.Landlord),
                TenantUsers = g.Count(u => u.Role == UserRoles.Tenant),
                ManagerUsers = g.Count(u => u.Role == UserRoles.Manager),
                AdminUsers = g.Count(u => u.Role == UserRoles.Admin),
                PendingLandlords = g.Count(u => u.Role == UserRoles.Landlord && u.ApprovalStatus == ApprovalStatuses.Pending),
                ApprovedLandlords = g.Count(u => u.Role == UserRoles.Landlord && u.ApprovalStatus == ApprovalStatuses.Approved),
                RejectedLandlords = g.Count(u => u.Role == UserRoles.Landlord && u.ApprovalStatus == ApprovalStatuses.Rejected),
                PendingIdentityVerifications = g.Count(u =>
                    (u.Role == UserRoles.Landlord || u.Role == UserRoles.Tenant) &&
                    u.IdentityVerificationStatus == IdentityVerificationStatuses.Pending)
            })
            .FirstOrDefaultAsync(ct);

        var propertyStats = await db.Properties.AsNoTracking()
            .GroupBy(p => 1)
            .Select(g => new
            {
                TotalProperties = g.Count(),
                ActiveProperties = g.Count(p => p.IsActive)
            })
            .FirstOrDefaultAsync(ct);

        var roomStats = await (
            from r in db.Rooms.AsNoTracking()
            join p in db.Properties.AsNoTracking() on r.PropertyId equals p.Id
            where p.IsActive
            group r by 1 into g
            select new
            {
                TotalActivePropertyRooms = g.Count(r => r.Status != RoomStatus.Inactive),
                OccupiedActiveRooms = g.Count(r => r.Status == RoomStatus.Occupied),
                AvailableRooms = g.Count(r => r.Status == RoomStatus.Available),
                MaintenanceRooms = g.Count(r => r.Status == RoomStatus.Maintenance)
            })
            .FirstOrDefaultAsync(ct);

        var recentPendingLandlords = await activeUsersQuery
            .Where(u => u.Role == UserRoles.Landlord && u.ApprovalStatus == ApprovalStatuses.Pending)
            .OrderByDescending(u => u.CreatedAt)
            .Take(5)
            .Select(u => new
            {
                id = u.Id,
                userName = u.UserName,
                fullName = u.FullName,
                email = u.Email,
                phoneNumber = u.PhoneNumber,
                createdAt = u.CreatedAt
            })
            .ToListAsync(ct);

        return Ok(new
        {
            data = new
            {
                pendingLandlords = userStats?.PendingLandlords ?? 0,
                approvedLandlords = userStats?.ApprovedLandlords ?? 0,
                rejectedLandlords = userStats?.RejectedLandlords ?? 0,
                pendingIdentityVerifications = userStats?.PendingIdentityVerifications ?? 0,
                totalUsers = userStats?.TotalUsers ?? 0,
                activeUsers = userStats?.ActiveUsers ?? 0,
                lockedUsers = userStats?.LockedUsers ?? 0,
                landlordUsers = userStats?.LandlordUsers ?? 0,
                tenantUsers = userStats?.TenantUsers ?? 0,
                managerUsers = userStats?.ManagerUsers ?? 0,
                adminUsers = userStats?.AdminUsers ?? 0,
                totalProperties = propertyStats?.TotalProperties ?? 0,
                activeProperties = propertyStats?.ActiveProperties ?? 0,
                totalActiveRooms = roomStats?.TotalActivePropertyRooms ?? 0,
                occupiedActiveRooms = roomStats?.OccupiedActiveRooms ?? 0,
                availableRooms = roomStats?.AvailableRooms ?? 0,
                maintenanceRooms = roomStats?.MaintenanceRooms ?? 0,
                recentPendingLandlords
            }
        });
    }
}
