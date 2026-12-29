# Tag Manager fixtures

Two container exports in the shape of "Admin → Export Container", written by hand on 2026-12-21:

- `export-leaky.json`: four tags, none with a consent requirement (`consentStatus: NOT_SET`).
- `export-gated.json`: the same four tags, each with "additional consent checks" (`consentStatus: NEEDED`).

**Not yet checked against a real export.** The field names follow the Tag Manager API (`consentSettings`, `consentStatus`, `consentType`), and exports use upper-case enum values. Nobody has compared them with a real export yet. Whoever has one should do that, or compare with the API reference in `docs/sources.md`. If the real shape differs, fix these files, keep the four tags and their meaning, and note it in the session report.
