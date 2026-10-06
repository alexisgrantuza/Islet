/** Notes to try the reader on. They cover dates, owners, links, decisions that are not tasks, and things already done. */
export interface SampleNote {
  id: string;
  label: string;
  title: string;
  text: string;
}

export const SAMPLE_NOTES: SampleNote[] = [
  {
    id: 'meeting',
    label: 'Meeting notes',
    title: 'Product sync',
    text: `Product sync, attendees: Maya, Dana, Leo, me

Decisions
- We ship the new onboarding flow on the 28th. No more scope changes.
- Pricing stays as is until Q1.

Actions
- Dana to send the signed contract to Acme by Friday 3pm. This one is urgent, legal needs it.
- I will review the pricing page copy before the end of the week.
- Leo: fix the login redirect bug, see https://github.com/acme/web/pull/142
- [ ] Book the venue for the offsite (next week is fine)
- [x] Share last month's metrics (done)
- Maya might look at the dark mode idea at some point, no rush.

Next sync is Thursday at 10.`,
  },
  {
    id: 'braindump',
    label: 'Messy brain dump',
    title: 'Monday brain dump',
    text: `ok so this week. need to call the dentist tmrw morning!! also renew the domain before it expires on 2026-10-14
should probably email Sam about the invoice, been putting it off
the roadmap doc is a mess, clean it up when i get a chance
dont forget mom's birthday sat - order flowers by thursday
thinking about whether to switch to the new CI... not a task yet
write the Q4 goals draft (big one, half a day at least) by next friday`,
  },
  {
    id: 'email',
    label: 'Email thread',
    title: 'Re: Launch checklist',
    text: `From: Priya
To: me, Tom
Subject: Re: Launch checklist

Hi both,

Thanks for the walkthrough yesterday. A few things I need from you before we can go live on the 3rd:

1. Tom, please confirm the load test results and post them in #launch by Wednesday EOD.
2. Could you update the status page template? It still says "beta".
3. I'll handle the press release. Nothing needed from you there.
4. Please send me the final screenshots for the store listing as soon as you can, that is blocking everything.

Also, great job on the demo! Happy with where this is.

Priya`,
  },
];
