# My Temple – Phase 2 red-team research brief: identity, duties, lifecycle

Date: 2026-12-21. Scope: desk research only, no code changes.

**Confidence labels.** [V] = read from the primary source this session (via an automated page summary, so re-check exact wording before quoting in a contract or audit). [S] = secondary source only. [U] = uncertain / not verified this session. NIST and OWASP are good-practice benchmarks, not Indian law.

---

## 1. Authentication, sessions, recovery

### What the sources say
| Area | NIST SP 800-63B-4 | OWASP ASVS 5.0.0 / Cheat Sheets |
|---|---|---|
| Length | Min 15 chars if password is the only factor; min 8 if used only with MFA (SHALL); allow at least 64 (SHOULD) [V] | 6.2.1: min 8, 15 strongly recommended [V] |
| Composition / rotation | No composition rules; no periodic change; force change on evidence of compromise (SHALL / SHALL NOT) [V] | 6.2.5 any composition; 6.2.10 no periodic rotation [V] |
| Blocklist | Compare on set/change; tell the user why it was rejected [V] | 6.2.4 top-3000 list at least; 6.1.2 / 6.2.11 context-specific words (e.g. temple, deity, town, department names) [V] |
| Hints / KBA | No unauthenticated hints, no security questions [V] | 6.4.2 same [V] |
| Usability | Allow password managers and autofill (SHALL), paste and show-password (SHOULD) [V] | — |
| Storage | Salted, suitable password-hashing scheme, salt of 32 bits or more [V] | — |
| Temporary credentials | No separate rule; CSP-assigned passwords must be random [V] | 6.4.1: random, expire after a short period or first use, never become the long-term password [V] |
| Throttling | No more than 100 consecutive failures per authenticator, lower allowed; growing delays (30 s up to 1 h), bot challenge, risk signals [V] | Count per account not per IP; threshold + observation window + duration; exponential back-off; reset still possible while locked; 6.1.1 prevent malicious lockout [V] |
| Sessions | AAL2: inactivity SHOULD be 1 h or less, overall SHOULD be 24 h or less. AAL3: 15 min and 12 h (12 h is SHALL). Session ends when either expires. Cookies Secure (SHALL), HttpOnly / SameSite / `__Host-` (SHOULD) [V] | 7.3.1 inactivity; 7.3.2 absolute lifetime; 7.2.4 new token on login; 7.4.2 kill sessions on disable/delete; 7.4.3 on factor change; 7.4.5 admin can terminate; 7.5.1 re-auth before sensitive changes [V] |
| Reset / recovery | Recovery always sends a notification; issued codes 6 digits or more, valid 10 min (SMS/voice) or 24 h (email); AAL2 needs two codes by different methods, or one code plus a bound authenticator, or re-proofing [V] | Same response and timing for existing and unknown accounts; random single-use expiring token; no account change until token is presented; no auto-login; rate-limit requests; notify user [V]. 6.4.3 reset must not bypass MFA; 6.4.6 admin may start a reset but never choose the password; 6.3.8 no enumeration [V] |
| SMS OTP | PSTN (SMS/voice) is a "restricted" authenticator: offer an alternative and document the risk [V] | 6.6.3 rate-limit OTP codes [V] |

### Recommended capabilities
1. One password policy for all roles: 15+ chars single-factor (8+ only where MFA is enforced), up to 64+, no composition rules, no forced rotation, blocklist of breached + common + context words, with a clear rejection reason.
2. MFA for the Commissioner-level role, EOs and module administrators (treat as AAL2). Workers and contractors: decide by risk. [U] Which roles get MFA is a design decision, not something the sources prescribe.
3. Temporary credentials: system-generated, single-use, short expiry, forced replacement at first login, never shown again, never chosen by an administrator.
4. Throttling per account plus per IP/device, progressive delay, no permanent lockout that an outsider can trigger; unlock through reset.
5. Sessions: idle and absolute timeouts per role tier; rotate the token at login and after re-authentication; terminate all sessions on password change, suspension, offboarding or role removal; admin "terminate sessions" action; re-authentication before approvals and profile changes.
6. Reset: identical message, status code and timing whether or not the account exists; hashed single-use tokens; notification on every reset and on every change of phone or email.

### Test cases
- 14-char single-factor password rejected; 64-char passphrase with spaces and Kannada script accepted; `Password@12345678` and `<templename>2026` rejected with a reason.
- No expiry prompt after 90 days; forced change after an admin flags compromise.
- Temp password: reuse after first login fails; expires unused; cannot be kept as the new password.
- 10 / 50 / 101 wrong passwords: delays grow, account is disabled by 100 at the latest, the correct password during back-off gives no hint. An attacker locking the EO's account cannot stop the EO from recovering.
- Login, reset and registration for known vs unknown vs suspended user: same body, status and response time (within tolerance).
- Reset token: second use fails; fails after expiry; requesting a new token invalidates the old one; reset does not skip MFA; all other sessions die.
- Idle and absolute timeout enforced server-side (replay the cookie after expiry); cookie flags present; session ID changes at login.
- Suspend a user who has an open session: the next request is refused.

Sources: https://pages.nist.gov/800-63-4/sp800-63b/authenticators · https://pages.nist.gov/800-63-4/sp800-63b/aal · https://pages.nist.gov/800-63-4/sp800-63b/session · https://pages.nist.gov/800-63-4/sp800-63b/events · https://pages.nist.gov/800-63-4/sp800-63b/passwords · https://github.com/OWASP/ASVS/blob/v5.0.0/5.0/en/0x15-V6-Authentication.md · https://github.com/OWASP/ASVS/blob/v5.0.0/5.0/en/0x16-V7-Session-Management.md · https://cheatsheetseries.owasp.org/cheatsheets/Authentication_Cheat_Sheet.html · https://cheatsheetseries.owasp.org/cheatsheets/Forgot_Password_Cheat_Sheet.html

---

## 2. Segregation of duties, maker-checker, delegation

### What the sources say
- **SAP Access Control (GRC)** runs SoD risk analysis against a rule set at **user level as well as role level**, so conflicts are found across everything one person holds. Conflicts that must remain are covered by documented mitigating controls with alerts when the control is not performed. Emergency ("firefighter") access is approved by an owner, time-boxed, fully logged and reviewed afterwards. Periodic User Access Review and SoD Review workflows remove unjustified access. [V]
- **NIST SP 800-53 Rev 5 AC-5** (separation of duties): define the duties that must be split and enforce them through access control, so one person cannot both initiate and approve. [S] – official control text was not retrievable this session.
- **NIC eOffice (eFile)**: file transfer on transfer / promotion / superannuation is a distinct role (INTRA_DEPARTMENT_TRANSFERRER), which the guidance says should not be combined with ADMIN / LOCAL_ADMIN. Delegation to personal staff is at a limited "ASSISTANT" level, with the officer's consent, set up by a nominated administrator. [V]
- [U] SAP approver-delegation behaviour, eOffice "link officer" / additional-charge handling, and any Karnataka HRMS pattern were **not verified**. Treat "no re-delegation" as recommended practice, not as a cited rule.

### Recommended capabilities
1. Maker-checker enforced on the **person ID**, not the role: the approver must differ from the creator and from the last editor, regardless of which role each is using and across all temples.
2. A conflict matrix checked when roles are granted (e.g. creates worker + approves worker; marks attendance + approves payment; grants roles + approves own grant). Either block, or allow only with a recorded mitigating control, an owner and an expiry.
3. No self-service on own records: nobody approves their own onboarding, attendance, pay, role grant, reset or delegation.
4. Small temples with one officer: escalate the check to the next authority instead of waiving it; report every exception.
5. Delegation: explicit start and end dates, limited to named duties, to a named person; the delegate cannot delegate onward; the delegate cannot approve items the delegator made, or their own; auto-expiry; audit entries record "X acting for Y"; the delegator sees a digest on return.
6. Emergency access: time-boxed, reasoned, second-person approved, reviewed afterwards.

### Test cases
- User holds maker in module A and checker in module A (or the same roles at two temples): approving own item is refused through both UI and API.
- Maker creates, is then given the checker role, and tries to approve the older item: refused.
- A edits B's draft and then approves it: refused (last-editor rule).
- Delegate tries to delegate again, to extend the end date, or to act after expiry: refused.
- Delegator and delegate together cannot complete a make-and-check pair.
- Granting a conflicting role produces a block or a logged exception with an owner; the exception appears in the report.
- Administrator cannot grant themselves a role or approve their own grant.

Sources: https://learning.sap.com/courses/exploring-the-fundamentals-of-sap-system-security/describing-sap-access-control · https://it.delhi.gov.in/sites/default/files/2025-05/roles-efile_application-efile.pdf · https://nvlpubs.nist.gov/nistpubs/SpecialPublications/NIST.SP.800-53r5.pdf (AC-5; text not read) · https://www.upguard.com/compliance/nist-sp-800-53/ac/ac-5 [S]

---

## 3. Joiner-mover-leaver, suspension, orphaned work, recertification

### What the sources say
- NIST 800-63B-4: invalidate authenticators promptly when the account ends, on request, on compromise or when eligibility lapses. Temporary suspension is allowed and should be reversible only after valid authentication plus a reactivation request. [V]
- ASVS 7.4.2: end all sessions when an account is disabled or deleted. [V]
- NIST 800-53 PS-4 (termination) and PS-5 (transfer): revoke access on exit; review and adjust every access right on a move. [S]
- One central-government eOffice transfer form (DoT) requires the officer's inbox and folders to be **empty before** the account is moved, with transfer order, relieving letter and joining report attached. [V] This is one department's practice, not a general rule.
- SAP GRC User Access Review: periodic certification by manager or role owner, with removal of anything not confirmed. [V]

### Recommended capabilities
1. **Joiner**: account created only from an approved appointment or engagement record (order number, date); maker-checked; temporary credential as in section 1; contractor accounts carry a mandatory end date.
2. **Mover** (transfer, additional charge, promotion): old temple and role access ends on the relieving date, new access starts on the joining date; no silent accumulation; additional charge is a dated assignment.
3. **Suspension** (reversible: leave, inquiry): login blocked, sessions and tokens killed, delegations made by and to the person frozen, history kept, a different person reinstates.
4. **Offboarding** (final: retirement, removal, contract end, death): credentials invalidated, roles removed, identifier never reused, record retained for audit. Separate reason codes for each.
5. **Orphaned work**: before a move or exit, list open items the person owns or must approve; block or warn until they are reassigned to a named successor. Reassignment must not break maker-checker (the successor cannot check what they made). Nothing is auto-approved.
6. **Reports**: users by role and temple; multi-role holders and SoD exceptions; dormant accounts; accounts with no linked active appointment; contractors past end date; active delegations; quarterly recertification sign-off by the EO and the district authority, with unconfirmed access removed. [U] The frequency is a suggestion, not a cited requirement.

### Test cases
- Suspended user: password login, reset flow, existing session, API token and active delegation all fail; reinstatement restores exactly the earlier roles.
- Offboarded user: cannot be reactivated by one administrator alone; old approvals still show their name.
- Transfer from temple A to temple B: access to A's data is refused from the relieving date; pending approvals at A appear in the orphan queue.
- EO offboarded with 5 pending approvals: the system forces reassignment; the successor who created 2 of them cannot approve those 2.
- Contractor end date passes: login is blocked automatically.
- The recertification report matches the database; a role not confirmed by the deadline is flagged or removed.

Sources: https://pages.nist.gov/800-63-4/sp800-63b/events · https://github.com/OWASP/ASVS/blob/v5.0.0/5.0/en/0x16-V7-Session-Management.md · https://www.cgca.gov.in/pdf/eOfficeAccountTransferForm.pdf · https://www.upguard.com/compliance/nist-sp-800-53/ps/ps-5 [S] · https://learning.sap.com/courses/exploring-the-fundamentals-of-sap-system-security/describing-sap-access-control

---

## 4. Indian rules – NEEDS DEPARTMENT CONFIRMATION

Nothing below is asserted as a binding requirement on My Temple. Each item is a question for the Department, its legal cell and the hosting agency.

| Topic | What was found | Question to confirm |
|---|---|---|
| **CERT-In Directions, 28 Apr 2022** | Commentary says they cover government organisations among others: report cyber incidents within 6 hours, keep ICT logs 180 days within India, sync clocks to NIC/NPL NTP, name a point of contact. [S] – official text not read this session | Do they apply to this system and its host? Who reports? Are logs (auth, admin, approval) kept 180 days in India and clocks synced? |
| **DPDP Act 2023 / DPDP Rules 2025** | Rules notified 13 Nov 2025; core fiduciary duties reported to start 13 May 2027. Safeguards include access control, logging and monitoring; logs kept at least 1 year; breach notice to the Board without delay, detailed report within 72 hours; affected persons told without delay. [S] law-firm summary | Who is the Data Fiduciary (Department or temple)? What is the lawful basis for worker and contractor data? [U] An employment-purpose ground and State exemptions exist in commentary but were **not verified** here. Aadhaar, bank and biometric fields: retention and masking? |
| **Karnataka HRI&CE Act 1997** (Act 33 of 2001) | India Code text: s.9 archakas and temple servants appointed by the Committee of Management with the Commissioner's approval; s.10 / 10A qualifications and disqualifications; s.13–15 register, staffing pattern, service conditions; s.16 penalties with appeal to the Commissioner within 30 days; s.24A Executive Officer appointed by Government or Commissioner; s.47 Commissioner may suspend an EO; s.3, 4, 24 Commissioner, **Deputy** Commissioner and Assistant Commissioner as controlling authorities. [V] for the first 51 sections only | Does the workflow's appointing, approving and suspending authority match these sections **as currently amended**? No transfer provision was found in the text read. Sections 52+, the Rules and later amendments were **not read**. Hereditary archakas and outsourced contractors may follow different norms. [U] |
| **Terminology** | The Act read uses "Deputy Commissioner" and "Commissioner"; the brief's "District Commissioner (Ministry)" does not appear in it. | Which statutory officer does this role map to? |
| **GIGW / state IT security policy / audit by a CERT-In empanelled auditor** | Not researched. [U] | Is a security audit required before go-live? |

Sources: https://www.internetsociety.org/wp-content/uploads/2022/06/IIB-India-CERT-In-Directions-2022.pdf · https://khaitanco.com/sites/default/files/2022-04/Ergo_30042022.pdf (not read) · https://www.khaitanco.com/sites/default/files/2025-11/ERGO%20-%20Digital%20Personal%20%20Data%20Protection%20Rules%20-%2015%20November%202025.pdf · https://static.pib.gov.in/WriteReadData/specificdocs/documents/2025/nov/doc20251117695301.pdf (not read) · https://www.indiacode.nic.in/bitstream/123456789/7825/1/33_of_2001_(e).pdf

### Design hedges while confirmation is pending
- Keep security and audit logs for at least 1 year, in India, with synchronised time. This satisfies both figures above if they apply.
- Make appointing, approving and suspending authorities **configurable per worker category** rather than hard-coded.
- Keep an incident-contact and breach-report template ready.

---

## Gaps in this brief
- NIST 800-53 control text (AC-2, AC-5, AC-6(7), PS-4, PS-5) was not read directly.
- SAP GRC approver delegation, eOffice link-officer / additional-charge handling, and Karnataka HRMS were not verified.
- CERT-In official text, the DPDP Act sections, and the Karnataka Rules and amendments were not read.
- All [V] items came through automated page summaries; confirm exact wording before quoting.
