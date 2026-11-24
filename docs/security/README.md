# BankerAI security and data documents

Five documents, written 24 Nov 2026 from the code as it stood at `ae04b41`. Each claim names the file,
test or live check behind it, so it can be re-verified rather than trusted.

| # | Document | Answers |
|---|---|---|
| 1 | [Security rules](01-security-rules.md) | How input is checked; how passwords and keys stay out of the code; transport protections |
| 2 | [Login and access](02-login-and-access.md) | Who signs in, how long they stay in, what each tier and the admin can see |
| 3 | [Data rules](03-data-rules.md) | What we keep, who processes it, when it is deleted, the law in Nigeria, Ghana, Kenya, Uganda and South Africa. **Draft for legal review.** |
| 4 | [Threat map](04-threat-map.md) | Where someone could break in, what stops them, the 24 Nov self-test, the brief for a pen test |
| 5 | [Launch checklist](05-launch-checklist.md) | Each protection with its proof and status; what must be done before the next launch |

A shareable copy (one Claude Doc, a tab per document, production counts and internal paths left out) is at https://claude.ai/artifact/6AtWr9uFmJCeeHffN9gG8S. It lists open weaknesses: share it only with people who need it.

The public Privacy Policy (`/privacy`) must agree with document 3. When code changes a fact in these
documents, update the document in the same commit.
