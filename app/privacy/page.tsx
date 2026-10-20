import Link from "next/link";

export const metadata = {
  title: "Privacy notice — FirstStep",
  description: "How FirstStep handles resume files and analysis requests.",
};

export default function PrivacyPage() {
  return (
    <main className="privacy-page shell">
      <Link className="back-link" href="/">← Back to FirstStep</Link>
      <div className="eyebrow"><span className="eyebrow-dot" /> PRIVACY NOTICE</div>
      <h1>How resume analysis handles your information</h1>
      <p className="privacy-updated">Last updated October 20, 2026</p>

      <section>
        <h2>What is sent for analysis</h2>
        <p>When you submit a resume, your browser sends the file to FirstStep’s analysis endpoint. The server extracts text from the PDF or DOCX in memory. The extracted resume text, plus the optional job title, company, and job description you provide, is sent to Groq to generate the report. FirstStep sends extracted text rather than the original file to Groq.</p>
      </section>

      <section>
        <h2>Storage and retention</h2>
        <p>The current FirstStep application code does not save uploaded files, extracted resume text, or reports to a database or disk. The report is returned to your browser and is not saved to a FirstStep account. This does not control transient handling by the hosting provider or Groq, which processes the text for the response. Groq says inference inputs and outputs are not retained by default, but may be temporarily retained for reliability or abuse monitoring unless the organization enables Zero Data Retention; see <a href="https://console.groq.com/docs/your-data" target="_blank" rel="noreferrer">Groq’s current data-retention documentation</a> and verify your account’s settings before uploading sensitive information. FirstStep does not promise a retention period for Groq or the hosting provider.</p>
      </section>

      <section>
        <h2>Your choices and questions</h2>
        <p>Do not upload a resume if you are not comfortable sending its extracted text to Groq. You can close the page before submitting. This beta has no account, in-product support address, or self-service deletion feature. For questions or data requests, contact the FirstStep operator through the channel where you received access to this beta. A public launch should provide a direct support contact before accepting public submissions.</p>
      </section>

      <section>
        <h2>Analysis limitations</h2>
        <p>Scores are estimates for guidance, not verified ATS scores or hiring predictions. Automated analysis can make mistakes; review the report before using it. FirstStep instructs the model to use only information supported by the resume and supplied job description.</p>
      </section>

      <p className="privacy-return"><Link className="button dark" href="/">Return to FirstStep</Link></p>
    </main>
  );
}
