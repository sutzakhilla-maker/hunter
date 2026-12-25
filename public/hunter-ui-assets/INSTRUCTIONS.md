# Hunter UI: instructions for ChatGPT

Hunter is a bug-hunting agent that finds bugs in protocols for rewards. Use these assets in the existing Hunter UI, from this GitHub repo.

## Rules
- Do not redesign or restyle the existing UI. The one color change: the dashboard background follows images/01-dashboard-background.jpg (average color #0e0e0e; use the image itself to keep the texture).
- Keep existing fonts, text, icons, behavior, API integrations and state management.
- Only refine cropping and framing, and add the motion listed below.
- Images 02-09 are visual references, not ready components. Do not copy their sample text, names, emails or watermarks.

## Where each goes
| File | Use | Motion |
|---|---|---|
| 01 | Dashboard background | None |
| 02 | Report composer and upload card | Upload progress only |
| 03 | Repo or contract address input states | Glow on focus |
| 04 | Do not use (white, clashes with dark theme) | None |
| 05 | Bug reports folder | Papers lift on hover |
| 06 + agent/ | Hunter avatar beside every chat response | Gentle float and sway; shadow shrinks as it rises; faster while thinking |
| 07 | Scanning/typing indicator | Three dots pulse in turn |
| 08 | Navigation: the dark rail on the right | Active circle slides |
| 09 | Do not use unless a similar panel already exists | None |

## Notes
- Keep the avatar on a gray (#6f6f6f) tile so the dark cloak stays visible.
- Respect the reduced-motion setting.
- Some references appear to be other designers' work: use them for direction and check rights before shipping.
