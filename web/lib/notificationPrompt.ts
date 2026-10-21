export const FAVOURITE_PICK_NOTIFICATION_PROMPT =
  "bankerai:favourite-pick-notification-prompt";

export interface FavouritePickNotificationDetail {
  home: string;
  away: string;
}

export function requestFavouritePickNotificationPrompt(
  detail: FavouritePickNotificationDetail,
): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(
    new CustomEvent<FavouritePickNotificationDetail>(
      FAVOURITE_PICK_NOTIFICATION_PROMPT,
      { detail },
    ),
  );
}
