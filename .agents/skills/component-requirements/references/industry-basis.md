# Industry basis of the component requirements practice

- ISO/IEC/IEEE 29148:2018, _Requirements engineering_: characteristics of individual requirements (necessary, appropriate, unambiguous, complete, singular, feasible, verifiable, correct, conforming) and of sets (complete, consistent, feasible, comprehensible, able to be validated).
- INCOSE, _Guide to Writing Requirements_ (v4, 2023): the rules behind those characteristics.
- Mavin et al., _Easy Approach to Requirements Syntax_ (EARS): the five sentence patterns.
- Meyer, _Design by Contract_: preconditions, postconditions and invariants for library interfaces, and the substitution rule.
- ISO/IEC/IEEE 29119 and the requirements traceability practice of 29148: each requirement traced to the tests that verify it, and each test to its requirement.
- NASA, _Software Engineering Handbook_, [SWE-052](https://swehb.nasa.gov/display/SWEHBVB/SWE-052+-+Bidirectional+Traceability+Between+Higher+Level+Requirements+and+Software+Requirements): links between levels run both ways, and an element without a parent is examined and either gets its missing source requirement or is questioned. Our `(for …)` and `(no reason found)`.
- Van Lamsweerde, goal-oriented requirements engineering (KAOS): "why" leads from a requirement up to a goal, "how" leads down, and a goal is refined completely when its parts together achieve it. Our promises and the downward review.
