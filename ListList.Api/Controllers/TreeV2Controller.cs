using ListList.Api.Contracts.Post;
using ListList.Data.Models.Interfaces;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace ListList.Api.Controllers;

[ApiController]
[Authorize]
[Route("api/tree/v2")]
public class TreeV2Controller(IUnitOfWork unitOfWork, ICurrentUserService currentUser) : ControllerBase
{
    [HttpPost("nodes/{nodeId:guid}/move")]
    [ProducesResponseType(StatusCodes.Status200OK)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status400BadRequest)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status401Unauthorized)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status404NotFound)]
    public Task<IActionResult> MoveNode(Guid nodeId, TreeNodePlacementRequest request)
        => Execute(async () =>
        {
            await unitOfWork.TreeV2Repository.MoveNode(
                await GetUserId(),
                nodeId,
                request.DestinationPartitionId,
                request.ParentId,
                request.BeforeNodeId);
            return Ok();
        });

    [HttpPost("nodes/{nodeId:guid}/copy")]
    [ProducesResponseType<Guid>(StatusCodes.Status200OK)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status400BadRequest)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status401Unauthorized)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status404NotFound)]
    public Task<IActionResult> CopyNode(Guid nodeId, TreeNodePlacementRequest request)
        => Execute(async () =>
        {
            var id = await unitOfWork.TreeV2Repository.CopyNode(
                await GetUserId(),
                nodeId,
                request.DestinationPartitionId,
                request.ParentId,
                request.BeforeNodeId);
            return Ok(id);
        });

    [HttpPost("nodes/{nodeId:guid}/promote")]
    [ProducesResponseType<Guid>(StatusCodes.Status200OK)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status400BadRequest)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status401Unauthorized)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status404NotFound)]
    public Task<IActionResult> PromoteNode(Guid nodeId, TreePartitionPlacementRequest request)
        => Execute(async () =>
        {
            var id = await unitOfWork.TreeV2Repository.PromoteNode(
                await GetUserId(),
                nodeId,
                request.BeforePartitionId);
            return Ok(id);
        });

    [HttpPost("partitions/{partitionId:guid}/move")]
    [ProducesResponseType(StatusCodes.Status200OK)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status400BadRequest)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status401Unauthorized)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status404NotFound)]
    public Task<IActionResult> MovePartition(Guid partitionId, TreePartitionPlacementRequest request)
        => Execute(async () =>
        {
            await unitOfWork.TreeV2Repository.MovePartition(
                await GetUserId(),
                partitionId,
                request.BeforePartitionId);
            return Ok();
        });

    [HttpPost("partitions/{partitionId:guid}/copy")]
    [ProducesResponseType<Guid>(StatusCodes.Status200OK)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status400BadRequest)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status401Unauthorized)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status404NotFound)]
    public Task<IActionResult> CopyPartition(Guid partitionId, TreePartitionPlacementRequest request)
        => Execute(async () =>
        {
            var id = await unitOfWork.TreeV2Repository.CopyPartition(
                await GetUserId(),
                partitionId,
                request.BeforePartitionId);
            return Ok(id);
        });

    [HttpPost("partitions/{partitionId:guid}/demote")]
    [ProducesResponseType<Guid>(StatusCodes.Status200OK)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status400BadRequest)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status401Unauthorized)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status404NotFound)]
    public Task<IActionResult> DemotePartition(Guid partitionId, TreeNodePlacementRequest request)
        => Execute(async () =>
        {
            var id = await unitOfWork.TreeV2Repository.DemotePartition(
                await GetUserId(),
                partitionId,
                request.DestinationPartitionId,
                request.ParentId,
                request.BeforeNodeId);
            return Ok(id);
        });

    private async Task<Guid> GetUserId()
        => await currentUser.GetUserId() ?? throw new UnauthorizedAccessException("A signed-in user is required.");

    private async Task<IActionResult> Execute(Func<Task<IActionResult>> operation)
    {
        try
        {
            return await operation();
        }
        catch (UnauthorizedAccessException exception)
        {
            return Problem(
                statusCode: StatusCodes.Status401Unauthorized,
                title: "Authentication required",
                detail: exception.Message);
        }
        catch (KeyNotFoundException exception)
        {
            return Problem(
                statusCode: StatusCodes.Status404NotFound,
                title: "Resource not found",
                detail: exception.Message);
        }
        catch (InvalidOperationException exception)
        {
            return Problem(
                statusCode: StatusCodes.Status400BadRequest,
                title: "Invalid tree operation",
                detail: exception.Message);
        }
    }
}
