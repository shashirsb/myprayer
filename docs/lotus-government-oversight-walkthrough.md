# Lotus Government oversight walkthrough

**11 December 2026 IST. The Ministry scan completed and produced zero flags.** The existing Lotus kitchen-scale work order selected for this walkthrough can first generate its flag on **25 December 2026 IST**, if still open under the same district policy.

## Browser evidence

| Check | Result |
| --- | --- |
| Local application | The operator verified that Docker container `myprayer-laptop-11-https-1` published 127.0.0.1:9443 to port 443. The walkthrough used the built-in browser and Development test login. |
| Lotus baseline | Signed in as `tester`, Executive officer · Lotus (lotus) · syn-dist-1. Government oversight showed 0 live, awaiting, overdue and closed flags, 0 remediation steps in every category, and no scheduled visit. |
| Ministry baseline | Used My assignment to select Deputy commissioner · syn-state · syn-dist-1. Of five district temples, Lotus was the only one watched. Its dashboard row showed zero across the flag, remediation and visit counts. District totals showed 0 scheduled, completed and missed visits. The officer's visit drawer showed no assigned visits. |
| Ministry scan | As the district Deputy commissioner, used **Scan temples now** after confirming one watched temple. The UI displayed **Saved**. A fresh page load still showed 0 flags across all statuses and zero in the Lotus row. |
| Source record | Switched through My assignment to Executive officer · Lotus. In Assets and maintenance, work order **TR-SYN-STATE-000006/WO/000003** was **Assigned** to **syn-maintenance-worker** (temple staff), severity **Normal**, due **18 December 2026**. Asset **TR-SYN-STATE-000006/AST/000001**, Lotus kitchen weighing scale, Lotus annex kitchen bench. The two earlier work orders were closed. No work order was altered. |
| Applicable rule | Returned through My assignment to the district Deputy commissioner. The OV-1 rules drawer showed district **syn-dist-1**, signal **maintenance_overdue**, threshold **7 days**, and **Pending departmental decision**. The UI identifies the proposed value as effective until decided. The scan compares IST calendar dates and excludes closed orders. |
| Earliest eligible scan for this order | **25 December 2026 IST** (18 December + 7 days), provided the order is still open and the policy and due date are unchanged. A scan is required to observe whether a flag is created. |

## Case evidence pending

No flag or visit reference exists for this run. The work-order severity, assignee and deadline above belong to the source record. Oversight severity, owner and response deadline must be read from the generated flag. The UI scan acknowledgment was observed; no flag-level audit entry, corrective action, submitted evidence, linked visit, inspector findings, independent decision or post-closure temple view was available to verify.

On or after eligibility, inspect the Lotus flags before scanning. Match the generated flag to the source work order before recording its reference. If the source has since closed, record that outcome and preserve its history.

## Session history

The operator confirmed the other walkthrough had finished and authorized the built-in session. During the initial Ministry drill-down the UI returned `ministry_assignment_required` and My assignment offered only a Lotus Helpdesk operator. The separate loopback host failed certificate validation. On resumption the browser showed a Lotus Accountant. A fresh development login as `tester` restored the expected assignments, and the scan and work-order checks above succeeded. The cause of the earlier session change was not established. No product fix, clock change, approval change, merge or deployment was performed.

## Module regression run and live retest — 11 December 2026 IST

On checkout `6270c70`, from `server/`, ran `node --test test/oversight*.test.ts` with Node v26.13.1. All 23 tests passed in 20.7 seconds, with 0 failed, skipped or cancelled. The four test files use isolated synthetic fixtures. Their reference numbers do not identify Lotus cases.

| Test file | Passed | Coverage |
| --- | ---: | --- |
| oversight.test.ts | 15 | Thresholds and severity, duplicate suppression, escalation, response and return, verified remediation, named inspector, satisfactory and unsatisfactory visits, missed visits, independent closure, permissions, exports, audit evidence, policy gates and page rendering |
| oversight-packs.test.ts | 5 | Drill-down counts, evidence chain, monthly packs, public disclosures, privileged access reviews and production gates |
| oversight-sources.test.ts | 2 | Additional heritage, amenity and works signals |
| oversight-seed.test.ts | 1 | Synthetic fixture integrity |

Retested the live built-in browser as Deputy commissioner in syn-dist-1. Lotus was the only watched temple. A scan showed Saved. After reload, all flags, remediation and visit counts were zero. Selecting the Lotus live count opened Red flags and showed “No flags to show.” The earlier assignment error did not recur during this retest.

The separate Chrome demo journey was not run because it launches an external browser and a separate seeded demo. The dedicated MongoDB integration check was not executed: this shell could not access the Mac Docker socket and had no mongod executable. The following Mac Terminal command runs that check against a disposable local replica set using a dynamically assigned port. It requires Docker Desktop, Node and the installed server dependencies.

```sh
(
  set -eu
  cd ~/Documents/ChatGPT/myprayer/vajra-ux/server
  container=$(docker run -d --rm -p 127.0.0.1::27017 mongo:8 --replSet rs0 --bind_ip_all)
  trap 'docker stop "$container" >/dev/null' EXIT
  for attempt in {1..60}; do
    if docker exec "$container" mongosh --quiet --eval 'db.adminCommand({ping:1}).ok' >/dev/null 2>&1; then break; fi
    sleep 1
  done
  docker exec "$container" mongosh --quiet --eval 'rs.initiate()'
  for attempt in {1..60}; do
    if docker exec "$container" mongosh --quiet --eval 'quit(db.hello().isWritablePrimary ? 0 : 1)' >/dev/null 2>&1; then break; fi
    sleep 1
  done
  endpoint=$(docker port "$container" 27017/tcp)
  MONGODB_URI="mongodb://$endpoint/?replicaSet=rs0&directConnection=true" node dev/mongo-oversight-check.ts
)
```
