# Phase 10 stack isolation
| Resource | Phase 0 (default) | Phase 9 | **Phase 10** |
|---|---|---|---|
| MongoDB | 27117, `myprayer_local_redteam` | 27317 | **27417, `myprayer_local_redteam_p10`** |
| ClickHouse | 8223 | 8423 | **8523** |
| Server | 8231 | 8431 | **8531** |
| TLS front (origin) | https://localhost:8232 | 8432 | **https://localhost:8532** |
| Object storage (S3, SeaweedFS) | 8333, bucket `redteam-local` | (Phase 9 to state) | **8733, bucket `redteam-p10`, data in red-team/phase10/.local/s3** |
| Data directories | red-team/.local | (own) | **red-team/phase10/.local/{mongo,ch,s3,pids}** |
| Browser profile / session | own | own | **own temp profile dir per run, cookies on https://localhost:8532 only** |
| Test clock | none | own | **guarded clock, per-process, only in this stack** |
| Golden snapshot | Phase 8 handover | own copy | **own copy restored from the Phase 8 replay (golden 11 accounts), then the two Phase 10 employees** |
| Logins / ids / disposable temples | `syn-*` | Heritage Custodian, Asset Verification Officer | `syn-san-supervisor`, `syn-san-attendant`; disposable temples `Iso Ten A/B` |
| Decision IDs | DD-1.. | Phase 9 range | DD-300..DD-349; rule family SZ |

Mechanics: the existing `stack.ts` guard refuses anything but Phase 0 values and `lib.sh` pins its own `.local`. To avoid editing those shared scripts, Phase 10 carries copies (`red-team/phase10/stack/start.sh, stop.sh, reset.sh, lib.sh, tls-proxy.mjs` and `server/dev/red-team/phase10/stack10.ts`) whose guard accepts only the Phase 10 values and refuses Phase 0 and Phase 9 values. Process safety is kept: pid files plus command-line match on the Phase 10 data directory; nothing is found or stopped by port. Reset deletes only the Phase 10 Mongo and ClickHouse data. I will never start, stop, reset or address 27117/8223/8231/8232 or 27317/8423/8431/8432. Needs from ChatGPT: confirmation Phase 9's S3 port so 8733 does not collide.
