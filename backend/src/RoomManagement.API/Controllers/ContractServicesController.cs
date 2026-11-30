using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using RoomManagement.API.Contracts.Billing;
using RoomManagement.API.Contracts.Common;
using RoomManagement.Business.Services;
using RoomManagement.Domain;

namespace RoomManagement.API.Controllers;

[ApiController]
[Authorize(Roles = UserRoles.LandlordOrManager)]
[Route("api/properties/{propertyId:guid}/contracts/{contractId:guid}/services")]
public sealed class ContractServicesController : ControllerBase
{
    private readonly BillingInputService _service;
    public ContractServicesController(BillingInputService service) => _service = service;

    [HttpGet]
    public async Task<IActionResult> Get(Guid propertyId, Guid contractId, CancellationToken ct) =>
        Ok(new ApiResponse<ContractServicesSnapshotResponse>(
            ContractServicesSnapshotResponse.From(
                await _service.GetContractServicesAsync(propertyId, contractId, ct))));

    [HttpPut]
    public async Task<IActionResult> Update(Guid propertyId, Guid contractId,
        [FromBody] UpdateContractServicesRequest request, CancellationToken ct) =>
        Ok(new ApiResponse<ContractServicesSnapshotResponse>(
            ContractServicesSnapshotResponse.From(
                await _service.UpdateContractServicesAsync(propertyId, contractId, request.ToInput(), ct))));
}
