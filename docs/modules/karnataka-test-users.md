# Karnataka development users

These fictional staff members are for local testing. Use **Development test login** and choose one assignment. To change duties, use **My assignment**. The Executive Officer and staff with roster read access can open **Users & Roles** in the temple workspace.

The ten-person limit applies only to the two generated temple teams. Ministry accounts have separate state or district assignments. No real ITMS IDs have been assigned.

## Nanjungudu Temple

| Name | Test username | Roles |
|---|---|---|
| Raghavendra Hegde | `syn-nan-raghavendra-hegde` | executive officer, committee chair |
| Shobha Murthy | `syn-nan-shobha-murthy` | appointed administrator, grant approver, procurement sanctioner |
| Prakash Gowda | `syn-nan-prakash-gowda` | ticketing supervisor, module supervisor, temple sponsor, accommodation supervisor, maintenance supervisor |
| Deepa Kulkarni | `syn-nan-deepa-kulkarni` | cashier, donation counter worker, print operator, helpdesk operator |
| Manjunath Shetty | `syn-nan-manjunath-shetty` | ritual lead, ritual worker, volunteer |
| Nandini Rao | `syn-nan-nandini-rao` | accountant, hundi counter, auditor, committee member |
| Suresh Bhat | `syn-nan-suresh-bhat` | asset custodian, procurement officer, maintenance worker, works contractor, vendor roster sponsor |
| Kavitha Naik | `syn-nan-kavitha-naik` | accommodation worker, housekeeper, kitchen lead, meal worker |
| Harish Kamat | `syn-nan-harish-kamat` | access administrator, photo enrollment operator, device support, crowd worker, gate verifier, grievance officer |
| Asha Patil | `syn-nan-asha-patil` | finance approver, works certifier, asset valuer, evaluation panel member, trustee |

## Kabballamma Temple

| Name | Test username | Roles |
|---|---|---|
| Venkatesh Gowda | `syn-kab-venkatesh-gowda` | executive officer, committee chair |
| Lakshmi Hegde | `syn-kab-lakshmi-hegde` | appointed administrator, grant approver, procurement sanctioner |
| Shankar Murthy | `syn-kab-shankar-murthy` | ticketing supervisor, module supervisor, temple sponsor, accommodation supervisor, maintenance supervisor |
| Anitha Rao | `syn-kab-anitha-rao` | cashier, donation counter worker, print operator, helpdesk operator |
| Ganesh Bhat | `syn-kab-ganesh-bhat` | ritual lead, ritual worker, volunteer |
| Suma Shetty | `syn-kab-suma-shetty` | accountant, hundi counter, auditor, committee member |
| Nagaraj Patil | `syn-kab-nagaraj-patil` | asset custodian, procurement officer, maintenance worker, works contractor, vendor roster sponsor |
| Preethi Kulkarni | `syn-kab-preethi-kulkarni` | accommodation worker, housekeeper, kitchen lead, meal worker |
| Ramesh Naik | `syn-kab-ramesh-naik` | access administrator, photo enrollment operator, device support, crowd worker, gate verifier, grievance officer |
| Geetha Kamat | `syn-kab-geetha-kamat` | finance approver, works certifier, asset valuer, evaluation panel member, trustee |

## Ministry

| Name | Test username | Roles |
|---|---|---|
| Chandrashekar Rao | `syn-kar-chandrashekar-rao` | ministry finance reviewer, deputy commissioner, registry operator |
| Lalitha Bhat | `syn-kar-lalitha-bhat` | ministry auditor, assistant commissioner, registry approver |
| Mohan Shetty | `syn-kar-mohan-shetty` | state oversight reader, district parishat member, catalogue reviewer |
| Sudha Gowda | `syn-kar-sudha-gowda` | department secretariat, jurisdiction reviewer, catalogue publisher, inspector |
| Vinay Hegde | `syn-kar-vinay-hegde` | hrice commissioner, sanctioner |
| Roopa Naik | `syn-kar-roopa-naik` | state parishat member |

## Data and setup

Kabballamma starts with its registry entry and staff only. Nanjungudu has weekly counter sales, stays, donations and meals from 1 December 2025, plus task examples across the other modules at setup time. All payments and images are synthetic.

From the server directory, run `node dev/preview-karnataka.ts` for a temporary preview. The process prints its temporary test password. Stopping it discards changes. For the dedicated empty laptop database, use `zsh dev/install-karnataka.command` from a committed checkout. The installer checks for existing data, builds the local containers and verifies both directories. It never resets a database.
