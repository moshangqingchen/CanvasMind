"use client";

import { memo, useId } from "react";
import styles from "./studio-mascot.module.css";

type Character = "dora" | "penguin" | "fish" | "shiro";

// The contours are separate from the sparse dust inside them. Short, round
// dashes draw the point clouds in a few paths, without a DOM node per star.
const figures = {
  dora: {
    silhouette: "M28 76C19 4 117-1 138 18Q175 5 176 50L173 68Q207 99 170 124L151 124Q140 135 133 135Q165 166 136 174L128 193Q112 208 100 193Q88 209 71 193L64 174Q36 166 65 135L45 124Q5 134 8 94Q8 76 28 76Z",
    outline: "M28 72C25 0 120 2 143 21M158 65C151 17 79 9 50 52L40 76M43 95Q42 135 100 135T157 95M51 88Q67 73 70 61L68 79Q81 76 84 55Q85 75 99 83L100 72L107 82Q116 72 116 55Q121 74 139 80L133 65L151 86M60 135Q34 174 66 171M140 135Q166 174 134 171M65 157Q62 197 85 198Q97 198 100 185Q103 198 115 198Q138 195 135 157M63 135Q59 153 104 149L113 174Q123 180 133 171L127 146Q141 144 139 134",
    details: "M152 58C125 55 124 16 152 15C181 14 185 51 161 53C140 55 133 27 151 25C170 23 169 46 156 44Q145 40 154 35M159 62Q171 46 185 49L181 68L164 63L173 79M91 116Q97 123 100 115Q105 123 110 116",
    side: "M44 94C44 59 9 59 9 96C9 131 45 132 44 94ZM26 104C4 88 22 81 26 90C37 80 43 91 26 104Z",
    stars: "M35 58h.1M154 22h.1M132 169h.1M45 125h.1",
  },
  penguin: {
    silhouette: "M26 125C-7-26 211-25 174 125Q191 112 187 139Q178 162 146 168Q143 182 127 189Q150 211 102 197L97 197Q50 211 73 189Q56 182 54 168Q22 161 13 139Q8 112 26 125Z",
    outline: "M28 128C-11-27 211-27 172 128M39 118C25 31 176 31 161 118Q154 138 100 138T39 118M46 90L66 69L65 81L86 78L90 66L93 78H112L115 69L119 78L134 81L132 68L154 90M89 116Q100 111 111 116Q100 137 89 116ZM53 143Q96 155 147 143M70 190Q99 199 130 190M68 54Q99 23 132 54Q98 72 68 54Z",
    side: "M47 132Q5 106 14 140Q26 160 53 166Q55 182 74 190Q51 208 95 199M68 156Q60 178 86 185M62 29C40 40 49 59 66 47Q79 28 62 29Z",
    details: "M60 37l-3 6M140 37l3 6M39 73L58 64M44 61L53 77M96 144L112 162L118 156L103 140",
    stars: "M71 20h.1M157 75h.1M22 142h.1M127 189h.1",
  },
  fish: {
    silhouette: "M30 69Q57 14 99 24Q140 12 169 69L194 89L173 96Q192 143 172 158Q189 178 142 177L129 201L70 201L58 177Q17 180 28 158Q8 140 27 96L6 89Z",
    outline: "M43 91Q22 28 99 28Q173 27 157 91Q135 80 136 62Q123 78 103 86L104 79L94 84Q76 76 76 57Q69 77 43 91ZM42 97Q47 133 100 133T158 97M99 26Q103 1 66 16Q98-10 107 24M49 148C46 129 154 129 151 148C147 159 53 159 49 148ZM50 149Q60 182 101 181Q143 182 150 149M56 175Q99 202 144 175M94 116Q99 121 106 116",
    side: "M36 64L23 75L5 87Q24 99 41 94M29 98C24 126 5 155 32 155Q15 177 49 170L62 167M41 114Q25 128 38 144M47 146Q26 154 45 165Q56 167 54 154ZM74 187Q69 207 93 198V193M65 14L74 31M84 13L88 29",
    details: "M39 49L33 36L45 27L52 29L54 20L68 17L76 20L83 12L96 12L101 17L107 12L121 14L128 20L136 18L147 24L151 33L162 33L168 46M158 55L176 47L176 64L155 56L141 65L140 46Z",
    stars:"M38 44h.1M175 63h.1M53 146h.1M127 177h.1",
  },
  shiro: {
    silhouette: "M35 69L33 19L67 40Q99 21 133 40L167 19L165 69Q179 103 165 116Q172 150 183 155Q154 185 126 182L120 199H80L74 182Q46 185 17 155Q30 143 35 116Q22 99 35 69Z",
    outline: "M57 47Q100 13 143 47M43 96Q47 136 100 136T157 96M43 94Q65 75 67 61L66 79Q80 77 84 59Q84 77 102 86L100 73L111 82Q122 72 120 55Q130 80 151 87M93 117Q100 122 107 117M61 134Q62 148 102 148L117 174L131 168L124 145Q141 144 138 132M63 175Q99 191 137 175M89 149L100 167L108 152",
    side: "M68 40L32 18Q29 41 39 67M58 47Q14 74 40 125L38 114Q39 128 28 146L38 142L24 163L42 157Q42 170 33 176Q62 179 68 154L58 175M73 184V197Q91 206 91 186",
    details: "M61 14C56-1 143-1 139 14C137 27 63 27 61 14ZM47 61L61 73M61 59L46 74M39 34L43 51L53 44M161 34L157 51L147 44",
    stars: "M73 8h.1M164 28h.1M53 67h.1M120 171h.1",
  },
} as const;

const sides = ["", "translate(200 0) scale(-1 1)"];

export const StudioMascot = memo(function StudioMascot({character, animated}: {
  character: Character; animated: boolean;
}) {
  const id = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const { outline, silhouette, side, details, stars } = figures[character];
  return (
    <svg className={styles.figure} viewBox="0 0 200 210" aria-hidden="true" focusable="false"
      data-character={character} data-animated={animated} data-particles="">
      <defs>
        <pattern id={id} width="31" height="34" patternUnits="userSpaceOnUse">
          <path d="M3 9h.1M22 13h.1M12 25h.1M29 32h.1" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round"/>
          <circle cx="14" cy="3" r="1.3" fill="currentColor" />
        </pattern>
      </defs>
      <path d={silhouette} fill={"url(#" + id + ")"} opacity=".46" />
      <g className={styles.dots} strokeLinecap="round" fill="none">
        <path d={outline} />
        {sides.map(flip => <g key={flip} transform={flip}>
          <path d={side} />
          <g className={styles.eyes}>
            <path d="M55 96C61 75 89 81 85 100C83 117 58 114 61 95Q64 82 77 85" />
            <circle cx="69" cy="91" r="3.5" fill="currentColor" stroke="none"/>
            <circle cx="77" cy="104" r="2" fill="currentColor" stroke="none"/>
          </g>
        </g>)}
        <path d={details} className={styles.detail} />
        <path d={stars} className={styles.spark} />
        <path className={styles.drift} d="M12 47h.1M190 109h.1M43 185h.1M16 152h.1M149 190h.1M187 71h.1M62 9h.1" />
      </g>
    </svg>
  );
});
