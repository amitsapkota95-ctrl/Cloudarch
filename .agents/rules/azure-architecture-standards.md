---
trigger: always_on
description: Official Microsoft Learn Azure Architecture Center & Well-Architected Framework diagramming standards for Azure Architecture Studio.
---

# Microsoft Azure Architecture Diagramming Standards

All diagrams, Azure Resource Graph discovery logic (`src/worker/azure.ts`), ELK auto-layout (`src/client/lib/elkLayout.ts`), and custom React Flow node/edge rendering in this repository MUST follow the official Microsoft Learn guidelines:
- Reference: https://learn.microsoft.com/en-us/azure/well-architected/architect-role/design-diagrams
- Icon Guidelines: https://learn.microsoft.com/en-us/azure/architecture/icons/
- Docs MCP Server: `https://learn.microsoft.com/api/mcp` (`microsoft.docs.mcp`)

## Mandatory Rules

1. **Directional Arrows Only (Avoid Bidirectional Double-Headed Arrows)**
   - Every relationship line must be a directional single-ended arrow showing initiating component → dependency.
   - Avoid double-headed bidirectional arrows (`<->`). For reciprocal relationships such as VNet Peering, render a single directional arrow annotated clearly (e.g., `VNet Peering (2-way)`) or separate labeled directional flows—never stack duplicate overlapping arrows on top of each other.
   - Always route arrows from optimal perimeter ports (`right → left` for left-to-right flow, `bottom → top` for vertical tiers).

2. **Architectural Accuracy (Private Endpoints vs. PaaS Placement)**
   - **Never** nest a PaaS service (Storage Account, Azure SQL Server, Key Vault, Cosmos DB, Azure OpenAI, App Service, ACR, Service Bus, Event Hubs) inside a Subnet or VNet container when it is accessed via a Private Endpoint or VNet Integration.
   - Place the **Private Endpoint** (`pe-*`) inside the target Subnet and connect it outward via a directional `Private Link` arrow to the PaaS service sitting outside the VNet boundary (within its Resource Group).
   - Only truly VNet-injected resources (VMs, Private Endpoints, Firewalls, Application Gateways, Bastion, Internal Load Balancers, AKS clusters, Container Apps Environments, and delegated Flexible DB servers) belong inside Subnets.

3. **Left-to-Right & Top-to-Bottom Visual Flow**
   - Arrange diagrams left-to-right by default: Ingress / Clients / Public IPs → Hub/Spoke VNets, Subnets & Compute → PaaS Data & Storage → Management / Observability (`Log Analytics`, `Application Insights`).

4. **Official Azure Icons & Clear Metadata**
   - Always use official Azure SVGs from `public/azure-icons/` without cropping, flipping, rotating, or stretching.
   - Resolve `kind`-specific icons accurately (e.g., Function Apps vs. App Services on `microsoft.web/sites`; Azure OpenAI vs. Cognitive Services on `microsoft.cognitiveservices/accounts`).
   - Display clear labels on every icon, container, and relationship: resource name, SKU/CIDR/VM size, and Azure region (`southeastasia`, `eastus2`, etc.).

5. **Consistent Line Semantics & Progressive Disclosure (C4)**
   - Use consistent stroke styling: animated Azure blue (`#0078D4`) directional arrows for active network/data flows (`Private Link`, `VNet Peering`, `VNet Integration`, `Backend Pool`), and clean solid directional arrows for structural/governance/diagnostics links (`Subnet NSG`, `Route Table`, `Hosted on`, `Diagnostics`).
   - Support layered C4 views (Subscription Overview → Resource Group Detail → Component Deep Dive) alongside a clean Single-Canvas Full Architecture view.
