# Accessibility checklist

The app is intended to work with a keyboard, screen reader, touch, and a narrow phone screen.

- Semantic headings, landmarks, native form controls, descriptive button text, and visible focus indicators.
- Status updates and loading/error messages are announced through live regions without moving focus unexpectedly.
- Air-quality meaning is expressed in text; color is secondary.
- Data source and observed/modelled distinction appear in the air context. Measurement time is visible on desktop and available through the mobile reading disclosure, never through hover alone.
- The sticky mobile strip states the action guidance and source type in text. Particle values are available in the nearby reading disclosure, where units and limits are explained. Color is not the only cue.
- Today tasks use labeled native checkboxes; the done count describes checked tasks, not a health or air-quality result. Optional AI plan goal selection is shown with button state, and **Copy this path** gives text feedback. Ask examples fill the input without sending it, and answers use a numbered list.
- City search and optional precise location have explicit labels and error states.
- Rate-limit responses give a wait-and-retry message in the relevant city, air, or Ask view. Medical-question safety guidance is labeled separately from AI-generated and rule-based answers.
- Respect reduced-motion preferences and browser text scaling.

Before submission, verify the live page at mobile and desktop widths with keyboard-only navigation and a screen reader. Record any issues found and fixed; this document describes design intent, not a claim of a certified audit.
