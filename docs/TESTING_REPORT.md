# Testing report

## Phase 1: foundation (3 Dec 2026)
| Suite | Result |
|---|---|
| Unit: money arithmetic (1.75 kg × 800 = 1,400.00; 0.1+0.2; rounding rules; formatting) | 3/3 |
| Unit: permissions and who-may-manage-whom | 5/5 |
| Integration: receipt numbers (50 concurrent transactions → 50 unique consecutive; per-branch sequences; rollback does not consume; inactive branch refused) | 4/4 |
| Browser (`tests/e2e/phase1.mjs`), 11 checks | 11/11 |

The browser checks cover:
- Redirect to login and security headers.
- Generic login error.
- Forced first password change.
- Branch create and duplicate code.
- Users per role.
- Cashier auto-branch and denied from admin.
- Manager scope: own branch, cashiers only.
- Lock after 5 wrong passwords, then unlock.
- Deactivation signs the user out.
- Audit entries.
- No horizontal scroll at 390 px.

Printing has **not** been tested on hardware yet (Phase 3).
