/**
 * WhatsApp click-to-chat helper.
 *
 * Naija-native support channel: 90%+ of the target market treats WhatsApp
 * as their default contact. This module centralises the founder's number
 * so a future migration (dedicated business line, WhatsApp Business API,
 * Twilio bot) touches one file.
 */

/** International format, no spaces or leading + or 0. wa.me expects this. */
export const SUPPORT_NUMBER = "2348123112505";

/** Human-readable format for display in the Footer / help pages. */
export const SUPPORT_NUMBER_DISPLAY = "+234 812 311 2505";

/** Business support email — served via Brevo on the bankerai.ng domain.
 *  Legit corporate contact channel (personal Gmail was flagging as
 *  unprofessional for a Naija .ng registrant). Set up in Brevo: Domains →
 *  bankerai.ng → Inbound Emails → forward `oitechdev@bankerai.ng` to the
 *  founder's personal inbox. */
// Re-exported, not redefined. This file used to declare its own copy, which
// is how the address ended up hardcoded in fourteen places: importers reached
// for whichever module they already had open. lib/site.ts owns it.
export { SUPPORT_EMAIL } from "@/lib/site";

/**
 * Build a wa.me link with an optional pre-filled message. Works on every
 * device — opens the native WhatsApp app on mobile, WhatsApp Web on desktop.
 */
export function whatsappLink(message?: string): string {
  const base = `https://wa.me/${SUPPORT_NUMBER}`;
  return message ? `${base}?text=${encodeURIComponent(message)}` : base;
}

/**
 * The public community group.
 *
 * Distinct from SUPPORT_NUMBER above, and the distinction matters: that is a
 * 1:1 line to the founder, this is a room full of other users. Anyone who
 * joins the group expecting a support reply will be disappointed, so every
 * surface labels them differently — "Message us" vs "Join the community".
 *
 * Centralised here for the same reason as the number: swapping the invite
 * (new group, reset link, moderation change) should touch one file.
 */
export const COMMUNITY_LINK = "https://chat.whatsapp.com/Jxt6uuAkgo834tFW3Gmz9R";

/** Canned messages for common support intents. Users can edit before sending. */
export const WA_TEMPLATES = {
  general: "Hi BankerAI — I have a question about the app.",
  login: "Hi BankerAI — I'm having trouble logging in. My email is: ",
  code:  "Hi BankerAI — my referral code isn't working properly. My code is: ",
  payment: "Hi BankerAI — I have a payment / subscription question.",
  feedback: "Hi BankerAI — I have some feedback on the app: ",
};
