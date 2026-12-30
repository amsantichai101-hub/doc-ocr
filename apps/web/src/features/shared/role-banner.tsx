"use client";

import * as React from "react";
import { Lock, ShieldAlert } from "lucide-react";
import { ROLE_DESCRIPTORS } from "@/lib/contracts";
import { useWorkspace } from "@/providers/workspace-context";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";

interface RoleGuardBannerProps {
  requireAdmin?: boolean;
  customMessage?: string;
}

export function RoleGuardBanner({
  requireAdmin = false,
  customMessage,
}: RoleGuardBannerProps) {
  const { actorContext, canManageWorkspace, isReadOnlyViewer } = useWorkspace();

  if (requireAdmin && !canManageWorkspace) {
    return (
      <Alert variant="warning">
        <Lock className="h-4 w-4" />
        <AlertTitle>
          โหมดอ่านอย่างเดียว (บทบาทปัจจุบัน:{" "}
          {ROLE_DESCRIPTORS[actorContext.actorRole].labelTh})
        </AlertTitle>
        <AlertDescription>
          {customMessage ??
            "หน้านี้สงวนสิทธิ์การแก้ไขเฉพาะ Workspace Admin เท่านั้น สามารถดูการตั้งค่าปัจจุบันได้ หรือสลับบทบาทที่แถบด้านบนเพื่อทดสอบการแก้ไข"}
        </AlertDescription>
      </Alert>
    );
  }

  if (!requireAdmin && isReadOnlyViewer) {
    return (
      <Alert variant="warning">
        <ShieldAlert className="h-4 w-4" />
        <AlertTitle>
          โหมด Viewer / Auditor (อ่านและตรวจสอบอย่างเดียว)
        </AlertTitle>
        <AlertDescription>
          {customMessage ??
            "บทบาท Viewer ไม่สามารถอัปโหลด สั่งรัน แก้ไข หรืออนุมัติเอกสารได้ แต่สามารถตรวจสอบข้อมูล ประวัติ Audit และดาวน์โหลดไฟล์ Excel ที่อนุมัติแล้ว"}
        </AlertDescription>
      </Alert>
    );
  }

  return null;
}
