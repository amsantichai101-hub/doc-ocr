using Microsoft.AspNetCore.Mvc;

namespace DocOcr.Api.Middleware;

/// <summary>
/// RFC 9457 ProblemDetails helper matching Blueprint Section 6.1 canonical error shape.
/// </summary>
public static class DocOcrProblemDetailsFactory
{
    public static ProblemDetails Create(
        int status,
        string errorCode,
        string title,
        string detail,
        string? instance = null,
        string? correlationId = null,
        IDictionary<string, string[]>? errors = null)
    {
        var problem = new ProblemDetails
        {
            Type = $"https://doc-ocr.local/errors/{errorCode.ToLowerInvariant().Replace('_', '-')}",
            Title = title,
            Status = status,
            Detail = detail,
            Instance = instance
        };

        problem.Extensions["errorCode"] = errorCode;
        if (!string.IsNullOrWhiteSpace(correlationId))
        {
            problem.Extensions["correlationId"] = correlationId;
        }

        if (errors is not null && errors.Count > 0)
        {
            problem.Extensions["errors"] = errors;
        }

        return problem;
    }
}
