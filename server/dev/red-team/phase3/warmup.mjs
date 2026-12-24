// Warm-up sign-in for the cold Red Team stack: the very first browser sign-in after a cold start can fail, so the replay script does one first.
import { launch, newPage, signIn, dcPassword } from '../phase1/lib.mjs';
const b = await launch(); const p = await newPage(b); const s = await signIn(p, 'syn-girish-bhat', dcPassword); console.log(JSON.stringify(s).slice(0, 200)); await b.close();
