<#-- Demo template for eComZline: invented, not a real application's. -->
{
  "serviceVersionNumber": "${(headers.serviceVersion)!"1.4"}",
  "receipt": "${headers.reference!"-"}",
  "status": "<#if body.accepted>Accepted<#else>Rejected</#if>"
}
