# Chess Master Firestore Security Specification

## 1. Data Invariants
- Every private account document `/users/{userId}` belongs strictly to the authenticated verified user matching `{userId} == request.auth.uid`.
- Public leaderboard profiles `/players/{playerId}` contain **zero PII** (no `email`, `phone`, or `address`) and always match `uid == playerId == request.auth.uid` on write, with `isPublic == true`.
- Every saved game `/users/{userId}/games/{gameId}` requires `exists(/databases/$(database)/documents/users/$(userId))`, `ownerId == userId == request.auth.uid`, and bounded `pgn` (`<= 25000` chars).
- Timestamps (`createdAt`, `updatedAt`) are strictly verified against `request.time`, and immutable fields (`uid`, `ownerId`, `createdAt`, `id`) cannot be altered after creation.

## 2. The Dirty Dozen Adversarial Payloads (Must Return PERMISSION_DENIED)
1. **Unauthenticated read/write**: Reading `/users/alice` or `/players/alice` without `request.auth`.
2. **Unverified email spoofing**: Authenticated user with `email_verified: false` writing to `/users/{uid}` or `/players/{uid}`.
3. **Cross-user PII read**: User `bob` attempting `get(/users/alice)` to read Alice's email.
4. **UID impersonation on create**: User `bob` creating `/users/bob` with `uid: "alice"` or `/players/alice`.
5. **Shadow / Ghost field injection**: Creating `/users/bob` with extra `"isAdmin": true` or `"role": "moderator"`.
6. **Immutable field tampering**: Updating `/users/bob` to change `createdAt` or `uid`.
7. **Timestamp forgery**: Creating `/users/bob` with client-forged `createdAt` instead of `request.time`.
8. **1.5KB Document ID Poisoning**: Creating `/users/bob/games/${'x'.repeat(200)}` (exceeds `128` char regex ID guard).
9. **Denial-of-Wallet PGN bloat**: Creating `/users/bob/games/g1` with `pgn` length `> 25000` chars.
10. **Array flooding**: Updating `/users/bob` with `solvedPuzzleIds` array exceeding `500` entries or non-string element `[123]`.
11. **Non-public leaderboard scrape bypass**: Listing `/players` where `isPublic != true` or unauthenticated list.
12. **Orphaned game archive write**: Writing `/users/bob/games/g1` when parent `/users/bob` does not exist.
