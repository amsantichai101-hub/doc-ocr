"use client";

import * as React from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Cloud,
  Cpu,
  FlaskConical,
  Loader2,
  RefreshCw,
  Save,
  ServerCog,
  ShieldCheck,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";
import {
  isDocOcrApiError,
  MOCK_SCENARIOS,
  type MockScenario,
  type ProviderType,
  type TestProviderConfigResponse,
  type WorkspaceProviderConfigDto,
} from "@/lib/contracts";
import { getProviderCapabilities } from "@/lib/api";
import { useWorkspace } from "@/providers/workspace-context";
import { RoleGuardBanner } from "@/features/shared/role-banner";
import {
  formatDateTimeTh,
  formatDurationMs,
  providerLabel,
} from "@/features/shared/format";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";
import { Skeleton } from "@/components/ui/skeleton";

const PROVIDER_CARDS: Array<{
  type: ProviderType;
  title: string;
  subtitle: string;
  badge: string;
  highlights: string[];
  icon: React.ComponentType<{ className?: string }>;
}> = [
  {
    type: "LOCAL_CPU",
    title: "Local CPU (2-Stage OCR)",
    subtitle: "openthaiocr 2.2.1 + qwen2.5:3b (llama-server)",
    badge: "MVP Default",
    highlights: [
      "รองรับโหมด OCR เท่านั้น (ไม่รองรับ Vision)",
      "Single-Queue FIFO สูงสุด 1 งานพร้อมกัน",
      "จำกัดไม่เกิน 5 หน้า/ไฟล์ (~60-85 วินาที/หน้า)",
    ],
    icon: Cpu,
  },
  {
    type: "MOCK_FOUNDRY",
    title: "Mock Foundry",
    subtitle: "In-process deterministic provider สำหรับทดสอบเต็มรูปแบบ",
    badge: "OCR + Vision",
    highlights: [
      "รองรับทั้งโหมด OCR และ Vision",
      "Independent Queue แยกจาก Local CPU",
      "จำลอง Latency และ Chaos Scenario (Parse Error / Timeout)",
    ],
    icon: FlaskConical,
  },
  {
    type: "AZURE_AI_FOUNDRY",
    title: "Azure AI Foundry",
    subtitle: "Plug-in พร้อมสลับใช้งานจริงใน Phase 2+ (Env Secret)",
    badge: "Plug-in Ready",
    highlights: [
      "รองรับทั้งโหมด OCR และ Vision สูงสุด 50 หน้า",
      "อ่าน API Key จาก Environment / Secret Vault เท่านั้น",
      "ไม่กระทบ UI, Queue, Compare หรือ Export",
    ],
    icon: Cloud,
  },
];

const SCENARIO_LABELS: Record<MockScenario, string> = {
  SUCCESS: "SUCCESS (สกัดข้อมูลปกติ)",
  MISSING_REQUIRED: "MISSING_REQUIRED (ฟิลด์บังคับว่าง)",
  PARSE_ERROR: "PARSE_ERROR (JSON เสีย / ทดสอบ Raw Fallback)",
  TIMEOUT: "TIMEOUT (จำลองหมดเวลา)",
  PROVIDER_UNAVAILABLE: "PROVIDER_UNAVAILABLE (จำลองบริการล่ม)",
};

export function ProviderSettingsScreen() {
  const {
    apiClient,
    actorContext,
    providerConfig,
    isLoadingContext,
    canManageWorkspace,
    refreshWorkspaceState,
  } = useWorkspace();

  const [draft, setDraft] = React.useState<WorkspaceProviderConfigDto | null>(
    null
  );
  const [isSaving, setIsSaving] = React.useState(false);
  const [isTesting, setIsTesting] = React.useState(false);
  const [testResult, setTestResult] =
    React.useState<TestProviderConfigResponse | null>(null);
  const [errorBanner, setErrorBanner] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (providerConfig) {
      setDraft(structuredClone(providerConfig));
      setTestResult(null);
      setErrorBanner(null);
    }
  }, [providerConfig]);

  const isDirty = React.useMemo(() => {
    if (!draft || !providerConfig) return false;
    return JSON.stringify(draft) !== JSON.stringify(providerConfig);
  }, [draft, providerConfig]);

  const selectedCapabilities = React.useMemo(
    () => (draft ? getProviderCapabilities(draft.activeProvider) : null),
    [draft]
  );

  function handleSelectProvider(nextProvider: ProviderType) {
    if (!canManageWorkspace || !draft) return;
    setDraft({
      ...draft,
      activeProvider: nextProvider,
      capabilities: getProviderCapabilities(nextProvider),
    });
    setTestResult(null);
    setErrorBanner(null);
  }

  async function handleSave() {
    if (!canManageWorkspace || !draft) return;
    setIsSaving(true);
    setErrorBanner(null);
    try {
      const updated = await apiClient.updateProviderConfig(actorContext, {
        activeProvider: draft.activeProvider,
        ocrModel: draft.ocrModel?.trim() || null,
        llmModel: draft.llmModel?.trim() || null,
        visionModel: draft.visionModel?.trim() || null,
        settings: draft.settings,
        rowVersion: draft.rowVersion,
      });
      setDraft(structuredClone(updated));
      await refreshWorkspaceState();
      toast.success(
        `บันทึกการตั้งค่า Provider (${providerLabel(updated.activeProvider)}) แล้ว`
      );
    } catch (err) {
      const msg = isDocOcrApiError(err)
        ? err.problem.detail
        : "ไม่สามารถบันทึกการตั้งค่า Provider ได้";
      setErrorBanner(msg);
      toast.error(msg);
    } finally {
      setIsSaving(false);
    }
  }

  async function handleTestConnection() {
    if (!canManageWorkspace || !draft) return;
    setIsTesting(true);
    setErrorBanner(null);
    try {
      const res = await apiClient.testProviderConfig(actorContext, {
        providerType: draft.activeProvider,
      });
      setTestResult(res);
      if (res.reachable) {
        toast.success(
          `ทดสอบการเชื่อมต่อ ${providerLabel(res.providerType)} สำเร็จ (${formatDurationMs(res.latencyMs)})`
        );
      } else {
        toast.error(
          `เชื่อมต่อ ${providerLabel(res.providerType)} ไม่สำเร็จ กรุณาตรวจสอบ Diagnostics`
        );
      }
    } catch (err) {
      const msg = isDocOcrApiError(err)
        ? err.problem.detail
        : "ไม่สามารถทดสอบการเชื่อมต่อได้";
      setErrorBanner(msg);
      toast.error(msg);
    } finally {
      setIsTesting(false);
    }
  }

  if (isLoadingContext || !draft || !selectedCapabilities) {
    return (
      <div className="mx-auto max-w-6xl space-y-6">
        <Skeleton className="h-10 w-80" />
        <div className="grid gap-4 md:grid-cols-3">
          <Skeleton className="h-44" />
          <Skeleton className="h-44" />
          <Skeleton className="h-44" />
        </div>
        <Skeleton className="h-72" />
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex items-center gap-2">
            <ServerCog className="h-5 w-5 text-primary" />
            <h1 className="text-xl font-semibold tracking-tight text-foreground">
              ตั้งค่า Provider และโมเดลประมวลผล
            </h1>
          </div>
          <p className="mt-1 text-xs text-muted-foreground">
            กำหนด Provider หลักของ Workspace, โมเดล OCR/LLM/Vision และพารามิเตอร์รันไทม์
            (การเปลี่ยน Provider ไม่มีผลย้อนหลังกับ ExtractionRun เดิม)
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => void handleTestConnection()}
            disabled={!canManageWorkspace || isTesting || isSaving}
          >
            {isTesting ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <RefreshCw className="h-4 w-4" />
            )}
            Test Connection
          </Button>
          <Button
            size="sm"
            onClick={() => void handleSave()}
            disabled={!canManageWorkspace || !isDirty || isSaving || isTesting}
          >
            {isSaving ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Save className="h-4 w-4" />
            )}
            บันทึกการตั้งค่า
          </Button>
        </div>
      </div>

      {/* Role Guard Banner (Operator / Viewer -> Read-only) */}
      <RoleGuardBanner requireAdmin />

      {errorBanner && (
        <Alert variant="destructive">
          <XCircle className="h-4 w-4" />
          <AlertTitle>ไม่สามารถดำเนินการได้</AlertTitle>
          <AlertDescription>{errorBanner}</AlertDescription>
        </Alert>
      )}

      {/* Provider Selection Cards */}
      <section aria-label="เลือก Provider หลักของ Workspace">
        <div className="grid gap-4 md:grid-cols-3">
          {PROVIDER_CARDS.map((card) => {
            const Icon = card.icon;
            const selected = draft.activeProvider === card.type;
            return (
              <button
                key={card.type}
                type="button"
                disabled={!canManageWorkspace}
                onClick={() => handleSelectProvider(card.type)}
                aria-pressed={selected}
                className={`group flex flex-col justify-between rounded-lg border p-4 text-left transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-75 ${
                  selected
                    ? "border-primary bg-brand-soft/60 ring-1 ring-primary"
                    : "border-border bg-surface hover:border-input hover:bg-subtle/40"
                }`}
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span
                        className={`flex h-8 w-8 items-center justify-center rounded-md ${
                          selected
                            ? "bg-primary text-primary-foreground"
                            : "bg-subtle text-muted-foreground"
                        }`}
                      >
                        <Icon className="h-4 w-4" />
                      </span>
                      <div>
                        <p className="text-sm font-semibold text-foreground">
                          {card.title}
                        </p>
                        <p className="text-[11.5px] text-muted-foreground">
                          {card.subtitle}
                        </p>
                      </div>
                    </div>
                    <Badge
                      variant={
                        selected
                          ? "solid"
                          : card.type === "MOCK_FOUNDRY"
                            ? "info"
                            : "secondary"
                      }
                    >
                      {selected ? "กำลังเลือก" : card.badge}
                    </Badge>
                  </div>

                  <ul className="mt-3 space-y-1.5 text-xs text-muted-foreground">
                    {card.highlights.map((item) => (
                      <li key={item} className="flex items-start gap-1.5">
                        <span className="mt-1 h-1.5 w-1.5 shrink-0 rounded-full bg-primary/70" />
                        <span>{item}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* BR-09 Vision Capability Warning on Local CPU */}
      {draft.activeProvider === "LOCAL_CPU" && (
        <Alert variant="destructive">
          <AlertTriangle className="h-4 w-4" />
          <AlertTitle>
            ข้อจำกัด Local CPU: ไม่รองรับโหมด Vision (BR-09) และจำกัดสูงสุด 5 หน้า/ไฟล์ (BR-11)
          </AlertTitle>
          <AlertDescription>
            Local CPU ทำงานด้วย 2-Stage Pipeline (<code>openthaiocr 2.2.1</code>{" "}
            ~2.1 วินาที/หน้า → <code>qwen2.5:3b</code> ~60-85 วินาที/หน้า)
            และจะปฏิเสธงานโหมด <strong>Vision</strong> ทันที (<code>422 PROVIDER_MODE_UNSUPPORTED</code>)
            หากต้องการรันโหมด Vision หรือเอกสารเกิน 5 หน้า ให้สลับเป็น{" "}
            <strong>Mock Foundry</strong> หรือเลือก Override Provider รายงานในหน้าอัปโหลด/Re-run
          </AlertDescription>
        </Alert>
      )}

      {/* Main Config Grid */}
      <div className="grid gap-6 lg:grid-cols-3">
        {/* Left 2 Columns: Model & Runtime Configuration */}
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle>การตั้งค่าโมเดลและพารามิเตอร์ ({providerLabel(draft.activeProvider)})</CardTitle>
            <CardDescription>
              ปรับชื่อโมเดล OCR, LLM และ Vision รวมถึงขีดจำกัดความจำและการจำลองทดสอบ
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-6">
            {/* Model Identifiers */}
            <div className="grid gap-4 sm:grid-cols-3">
              <div className="space-y-1.5">
                <Label htmlFor="ocrModel">OCR Engine / Model</Label>
                <Input
                  id="ocrModel"
                  className="font-mono text-xs"
                  value={draft.ocrModel ?? ""}
                  disabled={!canManageWorkspace}
                  onChange={(e) =>
                    setDraft({ ...draft, ocrModel: e.target.value })
                  }
                  placeholder="openthaiocr-2.2.1"
                />
                <p className="text-[11px] text-muted-foreground">
                  Stage 1 อ่านข้อความไทย/อังกฤษ
                </p>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="llmModel">Structured JSON LLM</Label>
                <Input
                  id="llmModel"
                  className="font-mono text-xs"
                  value={draft.llmModel ?? ""}
                  disabled={!canManageWorkspace}
                  onChange={(e) =>
                    setDraft({ ...draft, llmModel: e.target.value })
                  }
                  placeholder="qwen2.5-3b-instruct-q4_k_m"
                />
                <p className="text-[11px] text-muted-foreground">
                  Stage 2 สกัดฟิลด์ตาม Schema
                </p>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <Label htmlFor="visionModel">Vision Model</Label>
                  {!selectedCapabilities.supportsVisionMode && (
                    <Badge variant="danger">ไม่รองรับบน Local CPU</Badge>
                  )}
                </div>
                <Input
                  id="visionModel"
                  className="font-mono text-xs"
                  value={draft.visionModel ?? ""}
                  disabled={
                    !canManageWorkspace || !selectedCapabilities.supportsVisionMode
                  }
                  onChange={(e) =>
                    setDraft({ ...draft, visionModel: e.target.value })
                  }
                  placeholder="mock-foundry-vision-v1"
                />
                <p className="text-[11px] text-muted-foreground">
                  {selectedCapabilities.supportsVisionMode
                    ? "ใช้เมื่อเลือกโหมด Vision"
                    : "ถูกปิดใช้งานอัตโนมัติตาม BR-09"}
                </p>
              </div>
            </div>

            <Separator />

            {/* Provider-specific settings */}
            {draft.activeProvider === "LOCAL_CPU" && (
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <h4 className="text-sm font-semibold">
                    Local CPU Worker & RAM Guardrail
                  </h4>
                  <Badge variant="outline" className="font-mono text-[11px]">
                    Single-Queue FIFO (concurrency=1)
                  </Badge>
                </div>

                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label htmlFor="ocrBaseUrl">OpenThaiOCR Endpoint</Label>
                    <Input
                      id="ocrBaseUrl"
                      className="font-mono text-xs"
                      disabled={!canManageWorkspace}
                      value={draft.settings.localCpu.ocrBaseUrl}
                      onChange={(e) =>
                        setDraft({
                          ...draft,
                          settings: {
                            ...draft.settings,
                            localCpu: {
                              ...draft.settings.localCpu,
                              ocrBaseUrl: e.target.value,
                            },
                          },
                        })
                      }
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="llmBaseUrl">llama-server OpenAI Endpoint</Label>
                    <Input
                      id="llmBaseUrl"
                      className="font-mono text-xs"
                      disabled={!canManageWorkspace}
                      value={draft.settings.localCpu.llmBaseUrl}
                      onChange={(e) =>
                        setDraft({
                          ...draft,
                          settings: {
                            ...draft.settings,
                            localCpu: {
                              ...draft.settings.localCpu,
                              llmBaseUrl: e.target.value,
                            },
                          },
                        })
                      }
                    />
                  </div>
                </div>

                <div className="grid gap-4 sm:grid-cols-4">
                  <div className="space-y-1.5">
                    <Label htmlFor="numCtx">Context (num_ctx)</Label>
                    <Input
                      id="numCtx"
                      type="number"
                      className="font-mono text-xs tabular-nums"
                      disabled={!canManageWorkspace}
                      value={draft.settings.localCpu.numCtx}
                      onChange={(e) =>
                        setDraft({
                          ...draft,
                          settings: {
                            ...draft.settings,
                            localCpu: {
                              ...draft.settings.localCpu,
                              numCtx: Number(e.target.value) || 4096,
                            },
                          },
                        })
                      }
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="maxTokens">Max Output Tokens</Label>
                    <Input
                      id="maxTokens"
                      type="number"
                      className="font-mono text-xs tabular-nums"
                      disabled={!canManageWorkspace}
                      value={draft.settings.localCpu.maxTokens}
                      onChange={(e) =>
                        setDraft({
                          ...draft,
                          settings: {
                            ...draft.settings,
                            localCpu: {
                              ...draft.settings.localCpu,
                              maxTokens: Number(e.target.value) || 768,
                            },
                          },
                        })
                      }
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="maxPages">Max Pages (BR-11)</Label>
                    <Input
                      id="maxPages"
                      type="number"
                      min={1}
                      max={5}
                      className="font-mono text-xs tabular-nums"
                      disabled={!canManageWorkspace}
                      value={draft.settings.localCpu.maxPages}
                      onChange={(e) =>
                        setDraft({
                          ...draft,
                          settings: {
                            ...draft.settings,
                            localCpu: {
                              ...draft.settings.localCpu,
                              maxPages: Math.min(5, Math.max(1, Number(e.target.value) || 5)),
                            },
                          },
                        })
                      }
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="idleUnloadSeconds">Idle Unload (วินาที)</Label>
                    <Input
                      id="idleUnloadSeconds"
                      type="number"
                      min={15}
                      className="font-mono text-xs tabular-nums"
                      disabled={!canManageWorkspace}
                      value={draft.settings.localCpu.idleUnloadSeconds}
                      onChange={(e) =>
                        setDraft({
                          ...draft,
                          settings: {
                            ...draft.settings,
                            localCpu: {
                              ...draft.settings.localCpu,
                              idleUnloadSeconds: Number(e.target.value) || 60,
                            },
                          },
                        })
                      }
                    />
                  </div>
                </div>
              </div>
            )}

            {draft.activeProvider === "MOCK_FOUNDRY" && (
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <h4 className="text-sm font-semibold">
                    Mock Foundry Deterministic & Chaos Controls
                  </h4>
                  <Badge variant="info" className="font-mono text-[11px]">
                    Independent Lane (concurrency=2)
                  </Badge>
                </div>

                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label htmlFor="mockLatencyMs">Simulated Latency (ms)</Label>
                    <Input
                      id="mockLatencyMs"
                      type="number"
                      min={0}
                      max={30000}
                      step={250}
                      className="font-mono text-xs tabular-nums"
                      disabled={!canManageWorkspace}
                      value={draft.settings.mockFoundry.mockLatencyMs}
                      onChange={(e) =>
                        setDraft({
                          ...draft,
                          settings: {
                            ...draft.settings,
                            mockFoundry: {
                              ...draft.settings.mockFoundry,
                              mockLatencyMs: Math.max(
                                0,
                                Math.min(30000, Number(e.target.value) || 0)
                              ),
                            },
                          },
                        })
                      }
                    />
                    <p className="text-[11px] text-muted-foreground">
                      แนะนำ 1,200 - 3,000 ms เพื่อสังเกตสถานะคิวและ Progress
                    </p>
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="mockScenario">Default Mock Scenario</Label>
                    <Select
                      value={draft.settings.mockFoundry.mockScenario}
                      disabled={!canManageWorkspace}
                      onValueChange={(value) =>
                        setDraft({
                          ...draft,
                          settings: {
                            ...draft.settings,
                            mockFoundry: {
                              ...draft.settings.mockFoundry,
                              mockScenario: value as MockScenario,
                            },
                          },
                        })
                      }
                    >
                      <SelectTrigger id="mockScenario">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {MOCK_SCENARIOS.map((sc) => (
                          <SelectItem key={sc} value={sc}>
                            {SCENARIO_LABELS[sc]}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                </div>
              </div>
            )}

            {draft.activeProvider === "AZURE_AI_FOUNDRY" && (
              <div className="space-y-4">
                <Alert variant="info">
                  <ShieldCheck className="h-4 w-4" />
                  <AlertTitle>ความปลอดภัยของ API Key (Zero Secret in DB)</AlertTitle>
                  <AlertDescription>
                    ระบบไม่เก็บ API Key ลงฐานข้อมูล SQL Server และไม่ส่งกลับมายัง Browser
                    กรุณาตั้งค่า Secret ผ่าน Environment Variable หรือ Key Vault ที่ฝั่ง .NET 10 API
                  </AlertDescription>
                </Alert>

                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label htmlFor="azureEndpoint">Foundry Endpoint URL</Label>
                    <Input
                      id="azureEndpoint"
                      className="font-mono text-xs"
                      disabled={!canManageWorkspace}
                      placeholder="https://<resource>.services.ai.azure.com"
                      value={draft.settings.azureAiFoundry.endpoint}
                      onChange={(e) =>
                        setDraft({
                          ...draft,
                          settings: {
                            ...draft.settings,
                            azureAiFoundry: {
                              ...draft.settings.azureAiFoundry,
                              endpoint: e.target.value,
                            },
                          },
                        })
                      }
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="azureApiVersion">API Version</Label>
                    <Input
                      id="azureApiVersion"
                      className="font-mono text-xs"
                      disabled={!canManageWorkspace}
                      value={draft.settings.azureAiFoundry.apiVersion}
                      onChange={(e) =>
                        setDraft({
                          ...draft,
                          settings: {
                            ...draft.settings,
                            azureAiFoundry: {
                              ...draft.settings.azureAiFoundry,
                              apiVersion: e.target.value,
                            },
                          },
                        })
                      }
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="azureOcrDeployment">OCR Deployment Name</Label>
                    <Input
                      id="azureOcrDeployment"
                      className="font-mono text-xs"
                      disabled={!canManageWorkspace}
                      placeholder="gpt-4o-mini"
                      value={draft.settings.azureAiFoundry.ocrDeployment}
                      onChange={(e) =>
                        setDraft({
                          ...draft,
                          settings: {
                            ...draft.settings,
                            azureAiFoundry: {
                              ...draft.settings.azureAiFoundry,
                              ocrDeployment: e.target.value,
                            },
                          },
                        })
                      }
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="azureVisionDeployment">
                      Vision Deployment Name
                    </Label>
                    <Input
                      id="azureVisionDeployment"
                      className="font-mono text-xs"
                      disabled={!canManageWorkspace}
                      placeholder="gpt-4o"
                      value={draft.settings.azureAiFoundry.visionDeployment}
                      onChange={(e) =>
                        setDraft({
                          ...draft,
                          settings: {
                            ...draft.settings,
                            azureAiFoundry: {
                              ...draft.settings.azureAiFoundry,
                              visionDeployment: e.target.value,
                            },
                          },
                        })
                      }
                    />
                  </div>
                </div>
              </div>
            )}
          </CardContent>
        </Card>

        {/* Right Column: Capabilities & Test Connection Panel */}
        <div className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle>ความสามารถของ Provider</CardTitle>
              <CardDescription>
                บังคับใช้ทั้งหน้าเว็บและ API Gate (BR-08, BR-09, BR-11)
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3 text-xs">
              <div className="flex items-center justify-between py-1">
                <span className="text-muted-foreground">Queue Lane</span>
                <Badge variant="outline" className="font-mono">
                  {selectedCapabilities.queueLane}
                </Badge>
              </div>
              <div className="flex items-center justify-between py-1">
                <span className="text-muted-foreground">โหมด OCR</span>
                <Badge
                  variant={
                    selectedCapabilities.supportsOcrMode ? "success" : "danger"
                  }
                >
                  {selectedCapabilities.supportsOcrMode ? "✓ รองรับ" : "✗ ไม่รองรับ"}
                </Badge>
              </div>
              <div className="flex items-center justify-between py-1">
                <span className="text-muted-foreground">โหมด Vision</span>
                <Badge
                  variant={
                    selectedCapabilities.supportsVisionMode ? "success" : "danger"
                  }
                >
                  {selectedCapabilities.supportsVisionMode
                    ? "✓ รองรับ"
                    : "✗ บล็อก (BR-09)"}
                </Badge>
              </div>
              <div className="flex items-center justify-between py-1">
                <span className="text-muted-foreground">จำกัดหน้าต่อไฟล์</span>
                <span className="font-mono font-semibold text-foreground tabular-nums">
                  {selectedCapabilities.maxPagesPerDocument ?? "ไม่จำกัด"} หน้า
                </span>
              </div>
              <div className="flex items-center justify-between py-1">
                <span className="text-muted-foreground">On-Demand LLM Lifecycle</span>
                <span className="font-medium text-foreground">
                  {selectedCapabilities.requiresLocalLlmLifecycle
                    ? "เปิด (คืน RAM หลังว่าง)"
                    : "ไม่ต้องใช้"}
                </span>
              </div>
              <Separator />
              <div className="space-y-1 text-[11px] text-muted-foreground">
                <p>
                  อัปเดตล่าสุดโดย:{" "}
                  <span className="font-mono text-foreground">
                    {draft.updatedByActor}
                  </span>
                </p>
                <p>เวลา: {formatDateTimeTh(draft.updatedAt)}</p>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <div className="flex items-center justify-between">
                <CardTitle>ผลการทดสอบการเชื่อมต่อ</CardTitle>
                {testResult ? (
                  <Badge variant={testResult.reachable ? "success" : "danger"}>
                    {testResult.reachable ? "เชื่อมต่อได้" : "ไม่พร้อมใช้งาน"}
                  </Badge>
                ) : (
                  <Badge variant="secondary">ยังไม่ทดสอบ</Badge>
                )}
              </div>
              <CardDescription>
                กดปุ่ม Test Connection เพื่อตรวจความพร้อมของ Endpoint และ Diagnostics
              </CardDescription>
            </CardHeader>
            <CardContent>
              {!testResult ? (
                <div className="rounded-md border border-dashed border-border bg-subtle/40 p-4 text-center text-xs text-muted-foreground">
                  ยังไม่มีผลการทดสอบสำหรับ {providerLabel(draft.activeProvider)}
                </div>
              ) : (
                <div className="space-y-3 text-xs">
                  <div className="flex items-center justify-between rounded-md bg-subtle/60 px-3 py-2">
                    <span className="flex items-center gap-1.5 font-medium">
                      {testResult.reachable ? (
                        <CheckCircle2 className="h-4 w-4 text-status-success" />
                      ) : (
                        <XCircle className="h-4 w-4 text-status-danger" />
                      )}
                      {providerLabel(testResult.providerType)}
                    </span>
                    <span className="font-mono text-muted-foreground tabular-nums">
                      {formatDurationMs(testResult.latencyMs)}
                    </span>
                  </div>

                  <div className="space-y-2">
                    {testResult.diagnostics.map((diag) => (
                      <div
                        key={diag.code}
                        className={`rounded-md border p-2.5 text-[12px] ${
                          diag.severity === "ERROR"
                            ? "border-status-danger/30 bg-status-danger-soft text-status-danger"
                            : diag.severity === "WARNING"
                              ? "border-status-warning/30 bg-status-warning-soft text-status-warning"
                              : "border-border bg-surface text-foreground"
                        }`}
                      >
                        <p className="font-mono text-[11px] font-semibold">
                          {diag.code}
                        </p>
                        <p className="mt-0.5 leading-snug">{diag.message}</p>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
