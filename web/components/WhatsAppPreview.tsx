"use client";

import { MessageCircle } from "lucide-react";
/**
 * "Message BankerAI on WhatsApp" card with a branded avatar preview.
 *
 * Users see the BankerAI circular badge before they even open WhatsApp,
 * which reinforces brand recognition and reassures them they're contacting
 * a real business (not a random Nigerian phone number).
 *
 * Uses `/bankerai-whatsapp.png` — the same avatar set as our WhatsApp
 * Business profile picture.
 */
import Image from "next/image";
import { SUPPORT_NUMBER_DISPLAY, whatsappLink, WA_TEMPLATES } from "@/lib/whatsapp";

interface WhatsAppPreviewProps {
  /** Optional custom message body pre-filled in the WhatsApp thread. */
  message?: string;
  /** Compact = card row, hero = larger card. Defaults to compact. */
  variant?: "compact" | "hero";
  /** Optional heading override. */
  heading?: string;
  /** Optional subheading override. */
  subheading?: string;
}

export function WhatsAppPreview({
  message = WA_TEMPLATES.general,
  variant = "compact",
  heading,
  subheading,
}: WhatsAppPreviewProps) {
  const link = whatsappLink(message);
  const avatarSize = variant === "hero" ? 80 : 56;

  return (
    <a
      href={link}
      target="_blank"
      rel="noopener noreferrer"
      className="flex items-center gap-3 sm:gap-4 bg-surface-base border border-ng-green/40 hover:border-ng-green rounded-xl p-3 sm:p-4 transition-colors group"
      aria-label="Chat with BankerAI on WhatsApp"
    >
      <div className="relative shrink-0">
        <Image
          src="/bankerai-whatsapp.png"
          alt="BankerAI on WhatsApp"
          width={avatarSize}
          height={avatarSize}
          className="rounded-full border-2 border-ng-green/40 group-hover:border-ng-green transition-colors"
          priority={variant === "hero"}
        />
        {/* Small green dot to mimic WhatsApp's "online" indicator */}
        <span className="absolute bottom-0 right-0 w-3 h-3 bg-ng-green rounded-full border-2 border-surface-base" />
      </div>
      <div className="flex-1 min-w-0">
        <div className={`font-semibold text-ink-primary ${variant === "hero" ? "text-body-lg" : "text-body-sm"}`}>
          {heading || "BankerAI on WhatsApp"}
        </div>
        <div className="text-caption text-ink-tertiary truncate">
          {subheading || `Tap to chat · ${SUPPORT_NUMBER_DISPLAY}`}
        </div>
      </div>
      <div className="shrink-0 text-ng-green-light text-body-sm font-semibold flex items-center gap-1">
        <span className="hidden sm:inline">Open</span>
        <span><MessageCircle size={16} strokeWidth={2} aria-hidden="true" /></span>
      </div>
    </a>
  );
}
