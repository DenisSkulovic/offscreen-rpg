# Domain reset | Library low-resolution vision

**Owner direction:** The owner rejected the excessive complexity of the generated domain implementations and prefers clean replacements over mechanical rehabilitation. Capture the high-level responsibilities of the core game domains before deleting the rejected active packages. Start with Library/Workbench; then establish Storyteller and Campaign and identify any other necessary owners. Retain the product intent and necessary safety guarantees, not the previous implementation's incidental machinery.

**Agreed working direction:** [Library low-resolution vision](https://github.com/DenisSkulovic/offscreen-rpg/blob/19ffdc5b582d09126b9a091a15eb48aa176fd39d/work/designs/open/library-and-workbench/VISION.md). A versioned collection of story knowledge, pinned reference libraries and a mission-private Workbench; ordinary document operations using existing foundations; no LLM dependency in Library. Campaign owns admission and atomic scene/knowledge publication; Storyteller owns creative choices and tools. One Library package with cohesive Workbench responsibilities is the recommended working topology, not a ratified production contract.

**Supersession boundary:** This changes the next investigation order recorded in the [earlier replacement entry](library--replacement-design--9e843ab0212b4a1dbbf84842f4a89170.md). Do not resume its detailed SQL/specimen design automatically. The owner wants visions first and then a separately scoped removal before replacement construction; the exact removal set and dependency/data/lifecycle reconciliation remain open. No deletion, technical contract supersession, implementation or live operation is authorized here.

**Evidence:** Remote main `ce2d198eb560afc676c7a43f6cddd5fb39888819` inspected, including product Library documentation, concepts and design entry. Previous specimen inspected at `f8247fc4b62783508369ab33b80ad5482a9fdc3d`; no tests or runtime operations performed. Local dirty state unobserved by ChatGPT.

**Next:** Discuss Storyteller at the same low resolution; then Campaign. No construction packets or speculative schema design yet.
