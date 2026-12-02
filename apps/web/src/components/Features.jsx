import { CalendarIcon, ChromeIcon, FolderIcon, MailIcon, MicIcon, ResumeIcon } from "./icons.jsx";

const FEATURES = [
  { Icon: MailIcon, title: "Gmail, handled", text: "Search threads, read them, and draft replies. Sending always shows you the exact email first.", tryIt: "“Read my invoice thread and draft a reply asking for the October PDF.”" },
  { Icon: CalendarIcon, title: "Calendar at a glance", text: "Read-only access to your primary Google Calendar so Pengu can tell you what's coming up.", tryIt: "“What are my next five calendar events?”" },
  { Icon: ChromeIcon, title: "Works in your Chrome", text: "Finds your open tabs, switches to them, reads pages and searches the web inside your real Chrome profile.", tryIt: "“Find my open Wikipedia tab and read it to me.”" },
  { Icon: MicIcon, title: "Talk to it", text: "Speak your request and hear the answer. The transcript appears before anything runs, so you can check it.", tryIt: "Hold the mic, say what you need." },
  { Icon: FolderIcon, title: "Local files & apps", text: "Create folders and read files inside the folders you allow, and open approved apps like Notepad.", tryIt: "“Create a folder called receipts in my PenguSandbox.”" },
  { Icon: ResumeIcon, title: "Picks up where it left off", text: "Every step is recorded. If Pengu closes mid-task, it shows what finished and what's still pending, and won't repeat work.", tryIt: "Open the Pending tab and press Continue." },
];

export default function Features() {
  return (
    <section className="features" id="features" data-scene="features">
      <div className="wrap">
        <div className="section-head">
          <span className="eyebrow">What Pengu does</span>
          <h2>One small pet, a lot of busywork off your plate.</h2>
          <p>Click the pet for a quick request; double-click for the full workspace with your plan, history and approvals.</p>
        </div>
        <div className="grid">
          {FEATURES.map(({ Icon, title, text, tryIt }, i) => (
            // "lit" is toggled by the journey engine as Pengu walks past.
            <article className="card" data-lantern={i} key={title}>
              <span className="lamp" aria-hidden="true" />
              <div className="ico"><Icon /></div>
              <h3>{title}</h3>
              <p>{text}</p>
              <div className="try">{tryIt}</div>
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}
