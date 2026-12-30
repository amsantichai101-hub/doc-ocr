"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Activity,
  Cpu,
  FileCheck2,
  FileStack,
  GitCompareArrows,
  History,
  Lock,
  Menu,
  ServerCog,
  ShieldCheck,
  UploadCloud,
} from "lucide-react";
import {
  ACTOR_ROLES,
  ROLE_DESCRIPTORS,
  type ActorRole,
} from "@/lib/contracts";
import { SEED_IDS } from "@/lib/api";
import { useWorkspace } from "@/providers/workspace-context";
import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";
import { Separator } from "@/components/ui/separator";

interface NavItem {
  label: string;
  href: string;
  matchPrefix: string;
  icon: React.ComponentType<{ className?: string }>;
  adminOnly?: boolean;
}

const OPERATIONS_NAV: NavItem[] = [
  {
    label: "อัปโหลดและคิวงาน",
    href: "/queue",
    matchPrefix: "/queue",
    icon: UploadCloud,
  },
  {
    label: "ตรวจและแก้ไข (Mode A)",
    href: `/documents/${SEED_IDS.DOC_RECEIPT_COMPARE}/review`,
    matchPrefix: "/documents/",
    icon: FileCheck2,
  },
  {
    label: "เทียบผลข้ามรัน (Mode B)",
    href: `/documents/${SEED_IDS.DOC_RECEIPT_COMPARE}/compare`,
    matchPrefix: "/compare",
    icon: GitCompareArrows,
  },
  {
    label: "ประวัติและ Audit",
    href: "/history",
    matchPrefix: "/history",
    icon: History,
  },
];

const SETTINGS_NAV: NavItem[] = [
  {
    label: "ประเภทเอกสาร & ปลายทาง",
    href: "/document-types",
    matchPrefix: "/document-types",
    icon: FileStack,
    adminOnly: true,
  },
  {
    label: "ตั้งค่า Provider",
    href: "/settings/providers",
    matchPrefix: "/settings/providers",
    icon: ServerCog,
    adminOnly: true,
  },
];

function roleBadgeVariant(role: ActorRole): "default" | "info" | "secondary" {
  switch (role) {
    case "WORKSPACE_ADMIN":
      return "default";
    case "OPERATOR":
      return "info";
    case "VIEWER":
      return "secondary";
    default: {
      const _exhaustive: never = role;
      return _exhaustive;
    }
  }
}

function isNavActive(pathname: string, item: NavItem): boolean {
  if (item.matchPrefix === "/compare") {
    return pathname.endsWith("/compare");
  }
  if (item.matchPrefix === "/documents/") {
    return pathname.startsWith("/documents/") && pathname.endsWith("/review");
  }
  return pathname === item.href || pathname.startsWith(`${item.matchPrefix}/`);
}

function SidebarNavContent({
  onNavigate,
}: {
  onNavigate?: () => void;
}) {
  const pathname = usePathname();
  const { canManageWorkspace, apiMode } = useWorkspace();

  const renderGroup = (title: string, items: NavItem[]) => (
    <div className="space-y-1">
      <p className="px-3 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
        {title}
      </p>
      <nav className="space-y-0.5" aria-label={title}>
        {items.map((item) => {
          const Icon = item.icon;
          const active = isNavActive(pathname, item);
          const locked = item.adminOnly && !canManageWorkspace;

          return (
            <Link
              key={item.href}
              href={item.href}
              onClick={onNavigate}
              className={cn(
                "flex items-center justify-between gap-2 rounded-md px-3 py-2 text-[13px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                active
                  ? "bg-brand-soft text-brand-soft-foreground"
                  : "text-foreground hover:bg-subtle"
              )}
            >
              <span className="flex items-center gap-2.5 truncate">
                <Icon
                  className={cn(
                    "h-4 w-4 shrink-0",
                    active ? "text-primary" : "text-muted-foreground"
                  )}
                />
                <span className="truncate">{item.label}</span>
              </span>
              {locked && (
                <span
                  className="inline-flex items-center gap-1 text-[10.5px] text-muted-foreground"
                  title="อ่านอย่างเดียว (เฉพาะ Workspace Admin)"
                >
                  <Lock className="h-3 w-3" />
                </span>
              )}
            </Link>
          );
        })}
      </nav>
    </div>
  );

  return (
    <div className="flex h-full flex-col justify-between py-4">
      <div className="space-y-6 px-2">
        {renderGroup("ปฏิบัติการเอกสาร", OPERATIONS_NAV)}
        <Separator />
        {renderGroup("ตั้งค่า Workspace", SETTINGS_NAV)}
      </div>

      <div className="px-4 pt-4">
        <div className="rounded-md border border-border bg-subtle/70 p-3 text-[11.5px] text-muted-foreground">
          <div className="flex items-center justify-between">
            <span className="font-medium text-foreground">API Adapter</span>
            <Badge variant={apiMode === "live" ? "success" : "info"}>
              {apiMode === "live" ? "LIVE" : "MOCK"}
            </Badge>
          </div>
          <p className="mt-1 leading-snug">
            {apiMode === "live"
              ? "เชื่อมต่อ .NET 10 API โดยตรง"
              : "โหมดจำลองข้อมูลจาก 002_seed_dev.sql"}
          </p>
        </div>
      </div>
    </div>
  );
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const {
    workspaces,
    actorContext,
    providerConfig,
    queueSummary,
    setWorkspaceId,
    setActorRole,
  } = useWorkspace();
  const [mobileMenuOpen, setMobileMenuOpen] = React.useState(false);

  const activeProviderLabel =
    providerConfig?.activeProvider === "MOCK_FOUNDRY"
      ? "Mock Foundry · OCR + Vision"
      : providerConfig?.activeProvider === "AZURE_AI_FOUNDRY"
        ? "Azure AI Foundry"
        : "Local CPU · 2-Stage OCR";

  const activeProviderVariant =
    providerConfig?.activeProvider === "MOCK_FOUNDRY" ? "info" : "success";

  return (
    <div className="flex min-h-screen flex-col bg-canvas text-foreground">
      {/* Top Context Bar: height 56px, sticky (design/ux-flows-and-ia.md 2.2) */}
      <header className="sticky top-0 z-40 flex h-14 items-center justify-between gap-3 border-b border-border bg-surface px-3 lg:px-5">
        <div className="flex min-w-0 items-center gap-2.5">
          <Sheet open={mobileMenuOpen} onOpenChange={setMobileMenuOpen}>
            <SheetTrigger asChild>
              <Button
                variant="ghost"
                size="icon"
                className="lg:hidden"
                aria-label="เปิดเมนูนำทาง"
              >
                <Menu className="h-5 w-5" />
              </Button>
            </SheetTrigger>
            <SheetContent side="left" className="w-64 p-0">
              <div className="border-b border-border px-4 py-3.5">
                <SheetTitle>Doc-OCR Platform</SheetTitle>
                <SheetDescription>Customizable Document OCR</SheetDescription>
              </div>
              <SidebarNavContent onNavigate={() => setMobileMenuOpen(false)} />
            </SheetContent>
          </Sheet>

          <Link
            href="/queue"
            className="flex items-center gap-2 font-semibold tracking-tight text-foreground"
          >
            <span className="flex h-7 w-7 items-center justify-center rounded-md bg-primary text-xs font-bold text-primary-foreground">
              DO
            </span>
            <span className="hidden text-sm sm:inline">Doc-OCR</span>
          </Link>

          <Separator orientation="vertical" className="hidden h-5 sm:block" />

          <div className="w-40 sm:w-48">
            <Select
              value={actorContext.workspaceId}
              onValueChange={setWorkspaceId}
            >
              <SelectTrigger
                className="h-8 text-xs"
                aria-label="เลือก Workspace"
              >
                <SelectValue placeholder="เลือก Workspace" />
              </SelectTrigger>
              <SelectContent>
                {workspaces.map((ws) => (
                  <SelectItem key={ws.workspaceId} value={ws.workspaceId}>
                    {ws.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {/* Active Provider Status Pill */}
          <Link href="/settings/providers" className="hidden md:inline-flex">
            <Badge variant={activeProviderVariant} className="gap-1.5 py-1">
              <Cpu className="h-3.5 w-3.5" />
              <span>{activeProviderLabel}</span>
            </Badge>
          </Link>

          {/* Live Queue Pill */}
          <Link href="/queue" aria-live="polite">
            <Badge
              variant={
                queueSummary.processingCount > 0 || queueSummary.queuedCount > 0
                  ? "warning"
                  : "secondary"
              }
              className="tabular-nums gap-1.5 py-1"
            >
              <Activity className="h-3.5 w-3.5" />
              <span>
                กำลังทำ {queueSummary.processingCount} · รอคิว{" "}
                {queueSummary.queuedCount}
              </span>
            </Badge>
          </Link>

          {/* MVP Role Switcher */}
          <div className="flex items-center gap-1.5">
            <Badge
              variant={roleBadgeVariant(actorContext.actorRole)}
              className="hidden sm:inline-flex"
            >
              <ShieldCheck className="h-3 w-3" />
              {ROLE_DESCRIPTORS[actorContext.actorRole].shortLabel}
            </Badge>
            <Select
              value={actorContext.actorRole}
              onValueChange={(value) => setActorRole(value as ActorRole)}
            >
              <SelectTrigger
                className="h-8 w-[150px] text-xs sm:w-[172px]"
                aria-label="สลับบทบาทผู้ใช้งาน"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {ACTOR_ROLES.map((role) => (
                  <SelectItem key={role} value={role}>
                    {ROLE_DESCRIPTORS[role].labelTh}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>
      </header>

      {/* Main Layout: 240px Desktop Left Sidebar + Content */}
      <div className="flex flex-1">
        <aside className="hidden w-60 shrink-0 border-r border-border bg-surface lg:block">
          <div className="sticky top-14 h-[calc(100vh-3.5rem)]">
            <SidebarNavContent />
          </div>
        </aside>

        <main className="min-w-0 flex-1 p-4 lg:p-6">{children}</main>
      </div>
    </div>
  );
}
