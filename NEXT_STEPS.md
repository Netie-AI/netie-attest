# Next steps: publish and submit

Nothing below has been done. Pushing a public repo and submitting on DoraHacks are public actions and need Jian Hong's go-ahead.

## 1. Push to a public GitHub repo

The local repo is committed (branch default, one commit). Suggested name: `netie-attest`.

```bash
cd /workspace/money/stellar_hacks_netie
gh repo create Netie-AI/netie-attest --public --source . --remote origin --push
# or under the personal account:
# gh repo create jian-hong/netie-attest --public --source . --remote origin --push
```

Then check the repo page shows the README, and that `.data/` (demo keys) is not in it.

## 2. Record the demo video (Content Studio)

Brief: `DEMO_VIDEO_BRIEF.md`. Upload to YouTube (unlisted or public) and keep the link.

## 3. Submit on DoraHacks

1. Sign in at https://dorahacks.io/hackathon/stellar-hacks-full-orbit (Jian Hong's DoraHacks account).
2. Click Submit BUIDL / Submit project.
3. Fill in from `SUBMISSION.md`: name "Netie Attest", tagline, description, track "Default Track".
4. GitHub link: the public repo URL from step 1 (required).
5. Demo video link: optional.
6. Contract ID and tx hashes: include them in the description (already in SUBMISSION.md).
7. Submit before **29 Dec 2026, 20:00 UTC = 30 Dec 2026, 4:00 AM SGT**.

## 4. Optional improvements before the deadline
- Host the demo publicly (for example a small VM or container) and add the live link.
- Browser wallet signing instead of server-side demo keys.
- Swap the rule-based extractor for an AI extractor behind the same record format.
