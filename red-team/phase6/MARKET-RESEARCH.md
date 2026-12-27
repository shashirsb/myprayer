# Red Team Phase 6: Food and Prasada market research

Researched 2026-12-26 by web search and page fetch. Purpose: show how real temples and community kitchens run free meals, prasada and kitchens, and what official food-safety guidance says, so the My Temple Food and Prasada module can be tested against real practice.

## How to read this file

Every finding carries one of three marks and a source URL.

- **[verified: official source]**: read on the body's own site (fssai.gov.in, eatrightindia.gov.in, news.tirumala.org, sai.org.in, akshayapatra.org, srsmatha.org).
- **[reported: secondary source]**: a newspaper or a third-party guide. This includes press clippings that FSSAI hosts on its own site: the hosting is official, the content is a newspaper's.
- **[unverified]**: common knowledge or an inference that I could not tie to a page. Never treat these as rules.

Limits of this research:

- Pages were read through a fetch tool that summarises. Figures and quotes should be re-checked against the source before they go into any policy text.
- I could not read Schedule 4 Part V (catering) of the FSSAI licensing regulations, the FSSAI BHOG guidance document itself, or any Karnataka Muzrai circular in the original. Karnataka circulars are known here only through press reports.
- No official site was found for Kukke Subrahmanya, Dharmasthala or Udupi Sri Krishna Math food services. Those findings are all secondary.
- This file gives no storage temperatures, shelf-life durations or thresholds as requirements. Where a source states a number, it is that source's own figure for that source's own kitchen.
- Prices and volumes are dated; each is given with the year of its source.

## 1. Food-safety rules and guidance (FSSAI)

### 1.1 Licence or registration

1. Temples that offer prasad, langar or bhandara must obtain an FSSAI licence or registration according to the eligibility criteria; the FAQ gives no exemption for free distribution. [verified: official source] https://www.fssai.gov.in/upload/uploadfiles/files/FAQs_Licensing_Registration_26_07_2022.pdf (Q75)
2. Petty food businesses with annual turnover up to Rs 12 lakh register; above that a licence applies. Full state and central cut-offs are on the FoSCoS eligibility page, which I did not read. [verified: official source] same FAQ (Q4, Q11)
3. The regulations' definition of a petty food business operator includes a person who distributes food "in any religious or social gathering", except a caterer. [verified: official source] https://www.fssai.gov.in/docs/food-law/regulations/Comp_Licensing_Registration_Version_III_04_12_2026.pdf (reg. 1.2.1(4))
4. A licence is issued or renewed for 1 to 5 years at a time. [verified: official source] FAQ (Q37)
5. The 14-digit licence or registration number must appear on cash receipts, invoices, cash memos and bills. Registered petty manufacturers print the registration number on labels. [verified: official source] FAQ (Q112, Q119)
6. A true copy of the licence must be displayed at a prominent place in the premises. [verified: official source] compendium (reg. 2.1.4(6))
7. Licence conditions include employing at least one technical person to supervise production, and testing through an own or NABL-accredited laboratory at least once in six months. The compendium also requires yearly medical examination of food handlers and records of pest control. [verified: official source] compendium (Annexure 3 conditions 4 and 12; Schedule 4 Part II 10.1.2, 9.2.3). Whether each condition binds a given temple depends on whether it holds a licence or only a registration; that needs a food safety officer's reading.
8. The compendium says records are kept "for a period of one year or the shelf-life of the product, whichever is more". [verified: official source] compendium (Schedule 4 Part II 8.2)
9. Schedule 4 contains time and temperature clauses for receiving, cooking and holding food. They are not copied here. Read them in the source before any are configured. [verified: official source] same compendium
10. NGOs that distribute surplus food also need a licence or registration. A separate regulation covers recovery and distribution of surplus food (2019); I read only its press release, which states its aim of protecting good-faith food donors. [verified: official source] FAQ (Q76); https://www.fssai.gov.in/upload/uploadfiles/files/Press_Release_Gazette_Notification_Surplus_Food_06_08_2019.pdf

### 1.2 BHOG (Blissful Hygienic Offering to God)

11. BHOG aims to get places of worship to adopt food safety and hygiene in preparing, serving and selling prasad, and to train food handlers. [verified: official source] https://eatrightindia.gov.in/eatrightplaceofworship/assets/file/bhog-brochure.pdf
12. The BHOG steps are: the state food safety department identifies the place; it is licensed or registered under the Food Safety and Standards Act, 2006; a first audit by an empanelled third-party agency; FoSTaC training of food handlers; a second audit if scores are unsatisfactory; the state Food Safety Commissioner recommends; FSSAI certifies; the state keeps it up through periodic audits and training. [verified: official source] same brochure
13. BHOG certification is voluntary self-compliance and is valid two years; on a major non-compliance the certificate can be suspended until a compliance report is filed. It covers vendors selling prasad, packed or loose, and meals. [reported: secondary source] https://mail.fssai.gov.in/upload/media/FSSAI_news_Langars_Krishi_15_07_2021.pdf
14. BHOG audits look at one-way food flow, food-grade materials, temperature monitoring, water testing, no newspaper or non-food-grade plastic for packing, and records of procurement, maintenance, personal hygiene, medical certificates, pest control, visitors and training. Food safety display boards are put up for devotees. [reported: secondary source] https://fssai.gov.in/upload/uploadfiles/files/BHOG_NufFoods_Spectrum_03_05_2021.pdf
15. A 2018 FSSAI order extended BHOG nationwide and required vendors at places of worship to be licensed or registered; FSSAI issued a guidance document on food safety in places of worship. [reported: secondary source] https://mail.fssai.gov.in/upload/media/5a9e745d3f4a9FSSAI_News_BHOG_FNB_15_02_2018.pdf

## 2. Free meals (Annadanam, Dasoha, langar)

### 2.1 How service is planned: open, capacity based or token based

16. TTD (Tirumala) describes its free meal as served to an unlimited number of pilgrims. The main complex seats 4,000 at a time in four halls for about 14 hours a day, and food is also taken to queue lines and waiting compartments. [verified: official source, 2016] https://news.tirumala.org/?p=35344
17. TTD now reports about 1.8 lakh servings a day and over 3 lakh on peak days, from three kitchens working in shifts, one of them a bulk-supply kitchen for rest houses and other points. [reported: secondary source, 2026] https://www.thehansindia.com/news/cities/tirupathi/tirumalas-annaprasadam-grows-to-18-lakh-servings-a-day-1130863
18. Shirdi runs both models in one building: a free ground-floor hall entered with a free ticket from a counter, and two first-floor halls at Rs 50 a person. About 60,000 eat on a regular day and 85,000 to 100,000 on festivals. [verified: official source] https://sai.org.in/en/node/5930
19. Shirdi moved to coupons handed out after darshan and in guest rooms, checked again at the dining hall, so the free meal goes to devotees and hospital patients. [reported: secondary source, 2025] https://www.lokmattimes.com/maharashtra/shirdi-sai-baba-temple-trust-introduces-new-coupon-system-for-free-meals-at-prasadalaya-a505
20. Dharmasthala's Annapoorna hall serves 25,000 to 50,000 a day and about one lakh a day in the Lakshadeepa festival, with the same simple menu every day. [reported: secondary source, 2018] https://www.thehansindia.com/posts/index/Sunday-Hans/2018-03-17/A-wholesome-experience/367276
21. Kukke Subrahmanya serves a free lunch and dinner in fixed sittings; hours may change on festival days. [reported: secondary source, not the official site] https://kukkedevasthanam.org.in/temple-timings
22. Mantralayam serves about 25,000 a day and about 40,000 on Thursdays and festivals, in two halls seating 3,000 together. [reported: secondary source, 2022] https://www.hindu-blog.com/2022/07/food-served-to-devotees-at-mantralayam.html
23. Udupi Sri Krishna Math serves a simple meal in a common hall; about 5,000 ate at noon on the day meals resumed after the Covid closure. [reported: secondary source] https://www.deccanherald.com/india/karnataka/serving-meals-to-devotees-resume-in-udupi-937665.html
24. M.M. Hills (a Karnataka temple authority) serves Dasoha meals twice a day. [reported: secondary source] https://www.inkl.com/news/m-m-hills-temple-laddu-dasoha-meal-secure-fssai-licence
25. Pattern across these: the large kshetras do not cap devotees per day. They plan by sittings (hall seats and hours) and control entry with nothing, a free ticket or a coupon. Small temples serving a fixed number of plates is common practice but I found no source for it. [unverified]

### 2.2 Sponsorship of Annadanam

26. TTD funds meals from the interest on an endowment (corpus) built from donations, kept in fixed deposits. Larger donors get a pass book. [verified: official source, 2016] https://news.tirumala.org/?p=35344
27. TTD also sells a one-day sponsorship priced by meal (breakfast, lunch, dinner, or the whole day). The donor's name is displayed in the dining complex and the donor may serve food. TTD revises the amounts as commodity prices rise. [reported: secondary source, 2023] https://www.thehansindia.com/news/cities/tirupathi/tirumala-ttd-revises-donation-amount-for-annaprasadam-832520
28. Shirdi's Free Prasad Bhojan scheme takes a donation of Rs 50,000 or more for a booked date and shows the donor's name on a board that day. Its Annadan Fund donations carry an 80G deduction; another fund on the same page does not. [verified: official source] https://sai.org.in/en/node/5930
29. Kukke lists a per-person Anna Dana sponsorship as a counter seva. [reported: secondary source, not the official site] https://kukkedevasthanam.org.in/pujas-and-sevas
30. In-kind giving is large: most of TTD's vegetables are donated, and Dharmasthala and Udupi take grain and vegetables from devotees. [verified: official source, 2016] https://news.tirumala.org/?p=35344 ; [reported: secondary source] https://cultureandheritage.org/2024/03/annadana-the-sacred-food-offering-at-sri-krishna-matha-udupi.html
31. The Golden Temple does not use unbranded donated ghee or milk in the langar. So accepting an in-kind gift is a quality decision, not only a receipt. [reported: secondary source, 2018] https://fssai.gov.in/upload/media/5b4dc11e36875FSSAI_news_Shrine_Tribune_16_07_2018.pdf

## 3. Prasada: free and paid

### 3.1 Items, entitlement and limits

32. TTD gives one free laddu to every devotee who has darshan and sells extra laddus at a flat price (Rs 50 in 2020 and 2024). The Trust Board took the decision. [reported: secondary source] https://www.thenewsminute.com/andhra-pradesh/all-devotees-visiting-tirumala-get-one-free-tirupati-laddu-ttd-rolls-out-scheme-116421
33. To stop resale, TTD ties sales to identity: darshan token holders get the free laddu and may buy more; people with no token get two after Aadhaar is checked. The EO said about 1 lakh of 3.5 lakh daily laddus had been going to people without tokens. [reported: secondary source, 2024] https://www.thehansindia.com/andhra-pradesh/ttd-implements-aadhaar-linked-laddu-distribution-policy-to-combat-black-market-exploitation-903795
34. TTD laddus are booked online only together with a darshan ticket, never on their own. TTD stated a weight range for the laddu and said the weight of each daily batch is checked. [reported: secondary source, 2022] https://telanganatoday.com/ttd-urges-devotees-not-to-believe-in-misleading-news-on-online-sale-of-laddus
35. TTD's recipe is a fixed ingredient scale (dittam) per laddu; laddus are sold at counters inside the temple and in the queue complex. [verified: official source, 2016] https://news.tirumala.org/divine-fragrance-of-tiarupati-laddu/
36. Sevas carry their own prasada: at Kukke, named sevas end with prasada handed to the seva holder. [reported: secondary source, not the official site] https://kukkedevasthanam.org.in/pujas-and-sevas
37. Mantralayam sells its Parimala prasada at a subsidised rate, and does not perform sevas on Ekadasi, eclipse days and Sri Krishna Janmashtami. [reported: secondary source] https://www.hindu-blog.com/2022/07/food-served-to-devotees-at-mantralayam.html ; [verified: official source] https://www.srsmatha.org/mathadailysevas.php

### 3.2 How paid tariffs are set and approved

38. At M.M. Hills the laddu price was raised on the basis of production cost, by order of the Deputy Commissioner. [reported: secondary source] https://www.inkl.com/news/m-m-hills-temple-laddu-dasoha-meal-secure-fssai-licence
39. At Kukke the temple management committee proposed revised seva rates and the Hindu Religious and Charitable Endowments department approved them. The proposals waited several years and the previous revision was 15 years earlier. Reasons given were the cost of materials, wages and power. [reported: secondary source, 2025] https://www.thehansindia.com/news/cities/bengaluru/about-40-pooja-and-festival-services-see-revised-rates-1008517
40. Booking channel can change the price: one Kukke seva is listed at a higher rate online than at the counter. [reported: secondary source, not the official site] https://kukkedevasthanam.org.in/pujas-and-sevas
41. Which authority approves a prasada tariff for each temple category (A, B, C) in Karnataka, and whether a cost sheet is required, was not found in any official source. [unverified]

## 4. Kitchen operations

### 4.1 Estimating production

42. No temple publishes a forecasting method. What they publish is a normal-day figure and a peak-day figure, for example Mantralayam's ingredient quantities for a normal day and for a Thursday or festival. [reported: secondary source] https://www.hindu-blog.com/2022/07/food-served-to-devotees-at-mantralayam.html
43. TTD kept a buffer stock of 7 lakh laddus for the Brahmotsavam. [verified: official source, 2016] https://news.tirumala.org/divine-fragrance-of-tiarupati-laddu/
44. M.M. Hills states an installed capacity and an average daily output for laddus, and reaches capacity in peak season. [reported: secondary source] https://www.inkl.com/news/m-m-hills-temple-laddu-dasoha-meal-secure-fssai-licence
45. Dharmasthala publishes last-day festival quantities of rice and sambar. [reported: secondary source] https://www.thehansindia.com/posts/index/Sunday-Hans/2018-03-17/A-wholesome-experience/367276
46. Practical reading: quantity = expected people (by day type) x a standard recipe per person, cooked in batches through the sitting so the last batch can be cut. This is an inference. [unverified]

### 4.2 Ingredients: buying, receiving, issuing

47. TTD buys laddu and meal ingredients by online tender with a reverse auction for large orders, checks Agmark and FSSAI licences at bid stage, tests material in its own food laboratory before payment, and has a committee inspect the ghee supplier's plant. Rejection is frequent for some dry goods. [reported: secondary source] https://www.inkl.com/news/ttd-adopts-online-tender-system-for-procurement-of-raw-materials
48. The 2024 ghee case shows the failure mode: an unusually low quoted price, no adulteration test in house, samples not sent out, and substandard tankers found only later; the supplier was blacklisted and a new laboratory planned. [reported: secondary source] https://www.deccanchronicle.com/southern-states/andhra-pradesh/tirupati-laddu-row-ghee-suppliers-took-advantage-of-lack-of-in-house-testing-facilities-ttd-1824818
49. Akshaya Patra selects and rates suppliers, accepts raw material only after inspection against a specification, buys vegetables daily, and issues stock by first-in-first-out and first-expiry-first-out. [verified: official source] https://mail.akshayapatra.org/our-kitchens
50. Shirdi tests groceries, ghee and oils in an in-house laboratory. [verified: official source] https://sai.org.in/en/node/5930
51. Karnataka ordered Muzrai temples to use only Nandini (KMF) ghee for prasada and lamps, by circular in September 2024. [reported: secondary source] https://thenewsminute.com/amp/story/karnataka/after-tirupati-laddu-row-karnataka-govt-orders-temples-to-use-only-nandini-ghee

### 4.3 Batch records, quality and hygiene checks

52. TTD checks laddu trays at random every day for moisture and other contents in its food laboratory. [verified: official source, 2016] https://news.tirumala.org/divine-fragrance-of-tiarupati-laddu/
53. Akshaya Patra treats cooking temperature as a critical control point that is checked and recorded at intervals, keeps a quality officer in each kitchen, and runs monthly and surprise audits. [verified: official source] https://mail.akshayapatra.org/our-kitchens
54. After the 2018 Chamarajanagar poisoning, Karnataka ordered temples to install kitchen CCTV, take prior permission before serving prasada, have local health officers inspect prasada before it is served, and note the name of everyone who enters the kitchen or prepares prasada. [reported: secondary source] https://www.thenewsminute.com/karnataka/after-temple-poisoning-ktaka-govt-orders-cameras-kitchens-inspection-prasadam-93527
55. In 2024 the Muzrai Department said prasada samples would go to a food testing laboratory and be distributed only after testing. [reported: secondary source] https://starofmysore.com/?p=427021
56. M.M. Hills' FSSAI licence for laddu and Dasoha is renewable yearly, with a quality check by food safety staff every three months; its kitchen staff trained at Dharmasthala on the Muzrai Commissioner's suggestion. [reported: secondary source] https://www.inkl.com/news/m-m-hills-temple-laddu-dasoha-meal-secure-fssai-licence
57. BHOG work began at Kollur, Kukke, Dharmasthala and Sirsi Marikamba in 2022: monitoring of ingredients, storage and processing, and hygiene training for cooks. [reported: secondary source] https://www.udayavani.com/english-news/fssai-to-implement-quality-testing-of-prasada-in-4-temples-in-karnataka-coast
58. At the Golden Temple only designated cooks cook; volunteers cut vegetables; cooks cover their heads and wear aprons and gloves under BHOG. [reported: secondary source] https://fssai.gov.in/upload/media/5b4dc11e36875FSSAI_news_Shrine_Tribune_16_07_2018.pdf
59. No temple source describes a written batch record (batch number, cook, time, quantity). TTD's "each daily batch" weight check implies one. [unverified]

### 4.4 Leftovers, waste and damaged items

60. Shirdi sends plate leftovers to a biogas plant. [verified: official source] https://sai.org.in/en/node/5930
61. No source found states what a temple does with cooked food left unserved, with broken or underweight laddus, or with prasada past its date. Whether surplus cooked food may be given away falls under the surplus food regulation in finding 10. [unverified]

### 4.5 Packaged prasada: identification and shelf life

62. Tamil Nadu's temple department planned to print the shelf life on Palani panchamirtham containers. The duration is set by sending the product to the food safety authority for testing, not chosen by the temple. [reported: secondary source, 2018] https://mail.fssai.gov.in/upload/media/5a9e86190c34fFSSAI_News_Prasadam_TOI_24_01_2018.pdf
63. TTD's laddu holds a registered Geographical Indication, and its boondi-in-syrup form was devised for long keeping; TTD publishes no number of days on that page. [verified: official source, 2016] https://news.tirumala.org/divine-fragrance-of-tiarupati-laddu/
64. The label rules for packaged prasada (what must be printed, any exemption for loose prasada) are in the FSSAI labelling and display regulations, which I did not read. [unverified] https://www.fssai.gov.in/docs/food-law/regulations/Comp_Labelling_Display_Version_IX_04_12_2026.pdf

## 5. Festivals, closures and disruption

65. Festival load is two to four times a normal day at the temples above (findings 18, 20, 22), and TTD roughly doubles its volunteers on festival days. [verified: official source, 2016] https://news.tirumala.org/?p=35344
66. Meals stop while darshan continues: Udupi suspended meals from March 2020 and did not restart them when darshan reopened. [reported: secondary source] https://www.deccanherald.com/india/karnataka/serving-meals-to-devotees-resume-in-udupi-937665.html
67. A Deputy Commissioner closed M.M. Hills to devotees for four days by order. [reported: secondary source] https://www.inkl.com/news/m-m-hills-temple-laddu-dasoha-meal-secure-fssai-licence
68. A fuel shortage cut laddu output and changed the meal at Shirdi in 2026 (headline only; article not read). [reported: secondary source] https://www.theweek.in/news/india/2026/03/18/fewer-laddoos-changed-meals-lpg-crisis-hits-prasad-distribution-at-shirdi-sai-baba-temple.amp.html
69. Ritual calendars stop service on set days (finding 37). Whether a given Karnataka temple serves no meal on Ekadashi is local custom. [unverified]

## 6. Payments, receipts and refunds

70. Receipts for sold prasada must carry the FSSAI number (finding 5). [verified: official source]
71. Mantralayam publishes a support contact for a booking that failed after money was taken. So a paid-but-not-booked state is a known, supported case. [verified: official source] https://www.srsmatha.org/mathadailysevas.php
72. A third-party guide says Kukke seva cancellations a week ahead are usually refunded less a fee, and that the state portal publishes no refund percentages. [reported: secondary source, not the official site] https://kukkedevasthanam.org.in/pujas-and-sevas
73. No official source was found for refunds of advance prasada orders, for what a devotee gets when a paid item runs out, or for uncollected pre-paid prasada. [unverified]

## 7. Reporting for temple and Ministry oversight

Nothing found prescribes a Karnataka report format. The items below are what the sources show authorities actually asking about or acting on.

74. Licence or registration status and expiry, BHOG status, and audit results per temple (findings 1, 4, 12, 13, 56).
75. Laboratory test results for prasada and for ingredients, and which supplier and brand were used (findings 47, 48, 51, 55).
76. Who entered the kitchen and who cooked, per day (finding 54); food handler training and medical certificates (findings 7, 14).
77. Volumes: people fed and prasada made, sold and given free, per day and at festivals (findings 17, 18, 33, 44).
78. Money: sponsorship receipts by scheme and date, endowment income, paid prasada revenue and cost of production (findings 26 to 28, 38, 39).
79. Tariff history with the approving order (findings 38, 39).
80. Leakage: prasada issued without a matching darshan or seva entitlement (finding 33).

## Policy questions needing a departmental decision

Each default is provisional, is for the red-team build only, and is not department policy.

1. **Who approves a prasada item and its price?** Default: module administrator proposes with a cost sheet, EO approves, DC approves; the approving order number is stored with the tariff.
2. **Is a free meal open, ticketed or capped?** Default: per-temple setting, open by default, with an optional free token per sitting; no daily cap unless the EO sets one.
3. **Must a temple record its FSSAI licence or registration before the module can sell prasada?** Default: number and expiry are recorded and shown on receipts; a missing or expired entry raises a warning to EO and DC and does not block service.
4. **Who sets shelf life for packaged prasada?** Default: the system holds no built-in duration; the administrator enters the figure from the temple's own food-safety test or licence papers, and the EO approves it. Without one, the item is sold as same-day only.
5. **What happens to unserved cooked food?** Default: it is recorded with a reason and one of a fixed list of outcomes (served at next sitting the same day, given away, composted or biogas, discarded); the list is set by the department.
6. **What happens to damaged, underweight or out-of-date prasada?** Default: written off by the kitchen with a count and reason, EO approval above a limit the EO sets; never returned to sale.
7. **Does the e-ticket no-cancel rule apply to paid prasada?** Default: no. An advance order may be cancelled until production of its batch starts; after that no devotee cancellation.
8. **What does a devotee get when a paid item cannot be supplied?** Default: full refund to the original payment method, or a substitute only if the devotee accepts; the temple cannot keep the money.
9. **How long is pre-paid prasada held if not collected?** Default: until counter closing on the booked date, then recorded as uncollected; no refund; the EO may allow one re-issue.
10. **Is a pre-distribution check required before food is served?** Default: a named person records a taste and visual check for each batch; laboratory testing is recorded when done but is not a gate.
11. **Is the kitchen entry register required?** Default: yes, daily list of cooks and visitors, on by default (follows the reported 2018 order, which should be confirmed in the original).
12. **Are ingredient brands restricted?** Default: a per-item approved-brand list that the department can set (for example ghee); a purchase outside it needs EO approval with a reason.
13. **May in-kind donations go into the kitchen?** Default: received with a donor receipt and a quality acceptance step; unlabelled dairy, oil and ghee are declined unless the EO allows.
14. **What does an Annadanam sponsor receive?** Default: a receipt, the name shown for the sponsored date if the donor agrees, and no claim on a number of plates; unspent sponsorship stays in the Annadanam fund.
15. **Is there a limit on prasada per devotee?** Default: no limit; a per-temple limit per receipt can be switched on by the EO for scarce items.
16. **Who may close the kitchen or stop a sitting?** Default: the administrator for a sitting, the EO for a day or longer; paid orders on a closed day are refunded in full.
17. **Which food reports go to the DC, and how often?** Default: a monthly summary per temple with the items in section 7, plus an immediate alert for a failed test, a food-illness complaint or an expired licence.
18. **May surplus food be given to outside organisations?** Default: off until the department confirms the conditions under the surplus food regulation.

## Implications for My Temple

- **Plan by sitting and day type.** Real kitchens plan by hall seats, sittings and normal, weekly-peak and festival days, not by a daily head-count cap. Entry control (none, free token, coupon) should be a setting.
- **Entitlement is the main leakage control.** Free prasada tied to a darshan, seva or sponsorship record, and reports of issue without one, mirror what TTD had to add.
- **Recipes drive quantities.** A standard recipe per unit (the dittam idea) lets expected numbers turn into an ingredient request, and lets actual use be compared with the standard.
- **Receiving is a quality gate.** Goods receipt needs accept, reject and reason, supplier and brand, and a place for a test result. The ghee case came from a missing gate.
- **Batches must be traceable.** Batch number, cook, time, quantity made, check done, and where it went (served, sold, free, written off). Packaged items need the batch and the approved date on the label and in the sale record.
- **No built-in food-safety numbers.** Shelf life, temperatures and limits are entered and approved per temple from its own papers; the product ships none.
- **Compliance register per temple.** FSSAI number, type, expiry, BHOG status, audits, handler training and medical dates, with expiry alerts to EO and DC, and the FSSAI number printed on receipts.
- **Money flows differ.** Sponsorship is a donation (receipt, fund, optional name display). Paid prasada is a sale (tariff with approval trail, receipt, refund path when not supplied). Keep them separate.
- **Closures need a first-class path.** Stopping meals while darshan runs, a closed day, or a fuel or supply shortage must cancel or refund paid orders and show in reports.
- **Tariff changes are slow and external.** Store proposal, approvals and order reference; show the DC how long a proposal has waited.
