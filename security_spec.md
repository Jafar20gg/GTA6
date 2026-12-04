# Security Specification — Multi-Game Map Platform

## 1. Data Invariants
1. **Strict Game/Map Isolation**: Every `CommunityMarker`, `MarkerVote`, and `CustomMap` carries immutable `gameId` and `mapId` slugs (`^[a-z0-9_\-]+$`, 1..40 chars).
2. **Identity & Verification**: All writes (`create`, `update`, `delete`) require an authenticated Google user with `request.auth.token.email_verified == true`.
3. **Owner & Admin Governance**: Custom games and custom maps may be created by any verified user (`authorUid == request.auth.uid`), and edited/deleted only by their original creator or the platform owner (`jafar20gg@gmail.com` with `email_verified == true`).
4. **URL, Image & AdSense Safety**: External map URLs (`image_url` / `xyz_tiles`) must match `^https?://` or safe `./` relative paths `<= 1000` chars. Marker preview images allow safe URLs or compressed PNG/JPEG/WebP data URIs `<= 120000` chars. AdSense settings validate `ca-pub-\d+` and numeric `adSlot` IDs directly (zero raw HTML storage/injection).
5. **Atomic Single-Vote & Auto-Moderation**: Each verified user may cast at most one vote per marker (`votes/{request.auth.uid}`, updates blocked). Unpinned markers hitting `-3` net rejections may be atomically deleted by the triggering negative vote.
6. **Player Tips Subcollection**: `/community_markers/{markerId}/tips/{tipId}` restricts tips to `<= 280` chars with atomic `tipsCount` increment.

## 2. Adversarial "Dirty Dozen" Payloads (All Must Fail)
1. Unauthenticated create on `/custom_games/g1` or `/custom_maps/m1` -> DENIED.
2. Unverified email (`email_verified: false`) pretending to be admin email -> DENIED.
3. Creating `custom_maps/m1` or `platform_config/ads` with `javascript:alert(1)` -> DENIED.
4. Creating `custom_maps/m1` with `sourceUrl: "data:text/html,<script>"` -> DENIED.
5. Creating `custom_games/g1` with `authorUid` set to another user's UID -> DENIED.
6. Ghost/shadow field injection on `custom_games`, `custom_maps`, `community_markers`, or `tips` -> DENIED.
7. Uploading an oversized image chunk (`data.size() > 550000`) -> DENIED.
8. Non-owner user attempting to upload chunks to another user's `/custom_maps/{mapId}/chunks/{chunkId}` -> DENIED.
9. Non-admin user overwriting `/platform_config/catalog` or `/platform_config/ads` -> DENIED.
10. Non-owner user pinning a marker (`pinned: true`) or deleting another user's marker below `-3` -> DENIED.
11. Altering immutable fields (`gameId`, `mapId`, `createdAt`, `authorUid`) or switching an already-cast vote -> DENIED.
12. Unbounded `gameOrder` array (`size() > 100`) or malformed `adClient` / `adSlot` -> DENIED.
