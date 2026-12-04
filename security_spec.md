# Security Specification — Multi-Game Map Platform

## 1. Data Invariants
1. **Strict Game/Map Isolation**: Every `CommunityMarker`, `MarkerVote`, and `CustomMap` carries immutable `gameId` and `mapId` slugs (`^[a-z0-9_\-]+$`, 1..40 chars).
2. **Identity & Verification**: All writes (`create`, `update`, `delete`) require an authenticated Google user with `request.auth.token.email_verified == true`.
3. **Owner & Admin Governance**: Custom games and custom maps may be created by any verified user (`authorUid == request.auth.uid`), and edited/deleted only by their original creator or the platform owner (`jafar20gg@gmail.com` with `email_verified == true`).
4. **URL & Chunk Safety**: External map URLs (`image_url` / `xyz_tiles`) must match `^https?://` and `<= 1000` chars (blocking `javascript:` and `data:` schemes). Uploaded image chunks must belong to the parent map owner/admin and stay `<= 550000` chars.
5. **Atomic Vote Synchronization**: `confirmCount`/`rejectCount` updates on markers require an atomic transaction paired with `votes/{request.auth.uid}` via `getAfter()`/`existsAfter()`.

## 2. Adversarial "Dirty Dozen" Payloads (All Must Fail)
1. Unauthenticated create on `/custom_games/g1` or `/custom_maps/m1` -> DENIED.
2. Unverified email (`email_verified: false`) pretending to be admin email -> DENIED.
3. Creating `custom_maps/m1` with `sourceUrl: "javascript:alert(1)"` -> DENIED.
4. Creating `custom_maps/m1` with `sourceUrl: "data:text/html,<script>"` -> DENIED.
5. Creating `custom_games/g1` with `authorUid` set to another user's UID -> DENIED.
6. Ghost/shadow field injection on `custom_games`, `custom_maps`, or `community_markers` -> DENIED.
7. Uploading an oversized image chunk (`data.size() > 550000`) -> DENIED.
8. Non-owner user attempting to upload chunks to another user's `/custom_maps/{mapId}/chunks/{chunkId}` -> DENIED.
9. Non-admin user overwriting `/platform_config/catalog` -> DENIED.
10. Non-owner user editing or deleting another user's `custom_game` or `custom_map` -> DENIED.
11. Altering immutable fields (`gameId`, `mapId`, `createdAt`, `authorUid`) during update -> DENIED.
12. Unbounded `gameOrder` array (`size() > 100` or non-string first element) -> DENIED.
