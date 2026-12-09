# Wipstr & Pars Tarayıcı — Firestore Security Specification

## 1. Data Invariants
1. A `UserProfile` at `/users/{userId}` can only be read, created, updated, or deleted by the authenticated user whose `request.auth.uid == userId` (with `email_verified == true` for writes). Listing `/users` is strictly denied (`allow list: if false`) to isolate PII.
2. `UserProfile.uid` and `UserProfile.createdAt` are immutable after creation; `createdAt` and `updatedAt` must match server `request.time`.
3. Every `UserBookmark` at `/users/{userId}/bookmarks/{bookmarkId}` and `UserHistoryEntry` at `/users/{userId}/history/{historyId}` requires the parent `/users/{userId}` document to exist on create/update (`exists(...)` Master Gate) and enforces `ownerId == request.auth.uid == userId`.
4. All document IDs (`userId`, `bookmarkId`, `historyId`) must conform to `^[a-zA-Z0-9_\-]+$` (max 128 chars) on single-document operations (`get`, `create`, `update`, `delete`), and all strings/URLs enforce strict `maxLength` and scheme patterns (`http://`, `https://`, `wipstr://`).

## 2. Dirty Dozen Adversarial Payloads (Expected: PERMISSION_DENIED)
1. Unauthenticated read/write on `/users/{userId}` -> DENIED (`isSignedIn()` fails).
2. Unverified user (`email_verified: false`) creating `/users/{uid}` -> DENIED (`isVerifiedUser()` fails).
3. Cross-user `get` on `/users/{otherUid}` -> DENIED (`isOwner()` fails).
4. Root collection `list` on `/users` -> DENIED (`allow list: if false`).
5. Identity spoofing on create: `{ uid: "other_uid", ... }` at `/users/{myUid}` -> DENIED (`data.uid == request.auth.uid` fails).
6. Shadow field injection on profile create/update: `{ ..., isAdmin: true }` -> DENIED (`keys().hasOnly(...)` / `affectedKeys().hasOnly(...)` fails).
7. Client-forged timestamp: `{ ..., createdAt: "2020-01-01T00:00:00Z" }` -> DENIED (`incoming().createdAt == request.time` fails).
8. Immortal field tampering on profile update: changing `createdAt` or `uid` -> DENIED (`incoming().createdAt == existing().createdAt` & `affectedKeys().hasOnly(...)` fail).
9. Orphaned bookmark create when `/users/{uid}` does not exist -> DENIED (`exists(...)` Master Gate fails).
10. Poisoned document ID on bookmark create: `/users/{uid}/bookmarks/../../evil` or 200-char ID -> DENIED (`isValidId()` fails).
11. Unsafe URL scheme in bookmark/history: `{ url: "javascript:alert(1)" }` -> DENIED (`matches('^(https?|wipstr):\\/\\/.*')` fails).
12. Unscoped or cross-user `list` query on `/users/{otherUid}/bookmarks` -> DENIED (`request.auth.uid == userId && existing().ownerId == request.auth.uid` fails).
