/** Invented documents for the stories and browser tests of the document viewer. */
export const PARTS = `# The harbor ledger

The keeper counts the lamps each evening and writes the number here.

A second paragraph says that the door to <The Tower> opens.

## Things to remember

- The tide turns at dusk
- The bell has two ropes
  - The short one is for fog
  - The long one is for fire

1. Trim the wick
2. Fill the lamp

> Leave the stair light on.
>
> Somebody may still be coming up.

The word \`lantern\` is on the door.

\`\`\`
ring(bell, 2)
wait(until = "dawn")
\`\`\`

<aside>
  a note that only looks like markup
</aside>

---

[The keeper's rules](https://example.com/rules)
`;

export const DIRECTIONS = `An English paragraph before.

הדלת למגדל נפתחת.

An English paragraph after.

Keeper אומר שהדלת נפתחת.

- פעמון
  - ערפל
- Lamp

1. פתילה
2. שמן

> השאירו את האור דולק.
>
> מישהו אולי עוד מגיע.

> - רשימה בתוך ציטוט

\`\`\`
ring(bell, 2)
// הפעמון
צלצל
\`\`\`
`;

export const PLAIN = `A short line.
A long line runs on past the width of the page and goes on under its own words, not under its number.
שורה ארוכה ממשיכה מעבר לרוחב הדף ונמשכת מתחת למילים שלה, לא מתחת למספר שלה, עד סופה.
    An indented line keeps its spaces.`;
