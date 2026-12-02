using RoomManagement.Business.Interfaces;
using RoomManagement.Business.Services;
using RoomManagement.Data;

namespace RoomManagement.API.Infrastructure;

public sealed class ContractExpiryWorker : BackgroundService
{
    private readonly IServiceScopeFactory _scopes;
    private readonly ILogger<ContractExpiryWorker> _logger;

    public ContractExpiryWorker(IServiceScopeFactory scopes, ILogger<ContractExpiryWorker> logger)
    {
        _scopes = scopes;
        _logger = logger;
    }

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        var nextLifecycleCheck = DateTime.MinValue;
        while (!stoppingToken.IsCancellationRequested)
        {
            try
            {
                using var scope = _scopes.CreateScope();
                var now = DateTime.UtcNow;
                if (now >= nextLifecycleCheck)
                {
                    var draftExpiry = scope.ServiceProvider.GetRequiredService<ContractDraftExpiryService>();
                    var (cancelled, needsReview) = await draftExpiry.CancelInactiveAsync(now, stoppingToken);
                    if (cancelled > 0 || needsReview > 0)
                        _logger.LogInformation("Đã tự hủy {Cancelled} bản nháp; {NeedsReview} bản nháp cần đối soát cọc.",
                            cancelled, needsReview);
                    var contractStore = scope.ServiceProvider.GetRequiredService<IContractStore>();
                    await contractStore.ExpireDueAsync(VietnamDate.Today, stoppingToken);
                    nextLifecycleCheck = now.AddHours(1);
                }
            }
            catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested) { break; }
            catch (Exception ex)
            {
                if (stoppingToken.IsCancellationRequested) break;
                try { _logger.LogError(ex, "Không thể cập nhật hợp đồng hết hạn."); }
                catch (ObjectDisposedException) { break; }
                catch (AggregateException logError) when (
                    logError.Flatten().InnerExceptions.All(error => error is ObjectDisposedException))
                {
                    break;
                }
            }
            try { await Task.Delay(TimeSpan.FromMinutes(1), stoppingToken); }
            catch (OperationCanceledException) { break; }
        }
    }
}
