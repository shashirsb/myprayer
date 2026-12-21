`common-passwords.txt` is the 10,000 most common passwords from SecLists (Daniel Miessler et al., MIT licence),
https://github.com/danielmiessler/SecLists/blob/master/Passwords/Common-Credentials/10k-most-common.txt.
It is used offline by `src/password-policy.ts`; no password or hash ever leaves the server. A fuller breached-password dataset
(for example a downloaded k-anonymity range list) is a department decision (DD-13).
