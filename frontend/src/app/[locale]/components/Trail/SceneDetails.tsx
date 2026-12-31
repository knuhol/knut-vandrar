import styles from './Trail.module.scss'

export function Fire() {
  return (
    <g className={styles.fire} transform="translate(22 22) scale(.95)">
      <path
        fill="#d97a00"
        d="M379 314C364 314 363 303 367 294Q369 300 373 299C370 291 383 288 376 272C395 282 385 294 392 296Q394 294 395 289C403 306 394 314 379 314Z"
      ></path>
      <path
        fill="#f39200"
        d="M380 314Q367 311 372 300Q374 304 376 302Q375 297 383 287Q382 296 388 302Q391 307 388 310Q393 308 394 303Q396 314 380 314Z"
      ></path>
      <path
        fill="#faf4e5"
        d="M375 313Q372 310 376 306Q377 309 378 309L382 300Q392 315 375 313Z"
      ></path>
      <path d="M368 287l-1 -3" stroke="#f39200" strokeWidth="2.4" fill="none"></path>
      <path d="M392 281l1 -2" stroke="#f39200" strokeWidth="2.4" fill="none"></path>
      <path d="M375 278l-1 -2" stroke="#f39200" strokeWidth="2.4" fill="none"></path>
    </g>
  )
}

export function Swarm() {
  return (
    <g className={styles.swarm}>
      <g data-insect="">
        <g transform="translate(425 166) rotate(-11) scale(0.78)">
          <path
            fill="none"
            stroke="#293930"
            strokeWidth="1.55"
            d="M-9 1L-19 8M-5 2L-10 10L-6 15M-3 1L1 10L8 13M1 0L10 3L16 10M-5 0L-10 -6L-16 -5"
          ></path>
          <path
            data-wing=""
            d="M-3 -1C-5 -23 10 -24 6 -13Q5 -9 -3 -1ZM-2 0C11 -17 22 -12 15 -7Q9 -3 -2 0Z"
            fill="#e3e9e0"
            stroke="#293930"
            strokeWidth="1.5"
          ></path>
          <path fill="none" stroke="#293930" strokeWidth="3.8" d="M-5 1L0 0L13 -3"></path>
          <ellipse cx="-8" cy="1" rx="3.1" ry="3.1" fill="#293930"></ellipse>
          <ellipse cx="-2" cy="0" rx="4.2" ry="3.8" fill="#293930"></ellipse>
          <path fill="none" stroke="#b1beb3" strokeWidth="1.2" d="M5 -2L5.5 .4M9 -3L9.5 -.5"></path>
        </g>
      </g>
      <g data-insect="">
        <g transform="translate(508 122) rotate(10) scale(0.94)">
          <path
            fill="none"
            stroke="#293930"
            strokeWidth="1.55"
            d="M-9 1L-19 8M-5 2L-10 10L-6 15M-3 1L1 10L8 13M1 0L10 3L16 10M-5 0L-10 -6L-16 -5"
          ></path>
          <path
            data-wing=""
            d="M-3 -1C-5 -23 10 -24 6 -13Q5 -9 -3 -1ZM-2 0C11 -17 22 -12 15 -7Q9 -3 -2 0Z"
            fill="#e3e9e0"
            stroke="#293930"
            strokeWidth="1.5"
          ></path>
          <path fill="none" stroke="#293930" strokeWidth="3.8" d="M-5 1L0 0L13 -3"></path>
          <ellipse cx="-8" cy="1" rx="3.1" ry="3.1" fill="#293930"></ellipse>
          <ellipse cx="-2" cy="0" rx="4.2" ry="3.8" fill="#293930"></ellipse>
          <path fill="none" stroke="#b1beb3" strokeWidth="1.2" d="M5 -2L5.5 .4M9 -3L9.5 -.5"></path>
        </g>
      </g>
      <g data-insect="">
        <g transform="translate(535 211) rotate(-8) scale(0.71)">
          <path
            fill="none"
            stroke="#293930"
            strokeWidth="1.55"
            d="M-9 1L-19 8M-5 2L-10 10L-6 15M-3 1L1 10L8 13M1 0L10 3L16 10M-5 0L-10 -6L-16 -5"
          ></path>
          <path
            data-wing=""
            d="M-3 -1C-5 -23 10 -24 6 -13Q5 -9 -3 -1ZM-2 0C11 -17 22 -12 15 -7Q9 -3 -2 0Z"
            fill="#e3e9e0"
            stroke="#293930"
            strokeWidth="1.5"
          ></path>
          <path fill="none" stroke="#293930" strokeWidth="3.8" d="M-5 1L0 0L13 -3"></path>
          <ellipse cx="-8" cy="1" rx="3.1" ry="3.1" fill="#293930"></ellipse>
          <ellipse cx="-2" cy="0" rx="4.2" ry="3.8" fill="#293930"></ellipse>
          <path fill="none" stroke="#b1beb3" strokeWidth="1.2" d="M5 -2L5.5 .4M9 -3L9.5 -.5"></path>
        </g>
      </g>
      <g>
        <path
          fill="none"
          stroke="#293930"
          strokeWidth="1.4"
          strokeDasharray="3 4"
          d="M441 169C464 182 484 151 469 150C455 149 466 179 493 133"
        ></path>
      </g>
    </g>
  )
}

export function Moose() {
  return (
    <g className={styles.head}>
      <path fill="#392e25" d="M146 207Q145 197 155 191Q156 201 150 206Z"></path>
      <path
        fill="#503e31"
        d="M131 199Q145 193 152 208L161 219L149 226L134 222L126 226L124 214Z"
      ></path>
      <path
        fill="#806447"
        d="M152 208C158 216 175 214 171 228Q165 235 149 226Q147 217 152 208Z"
      ></path>
      <path fill="#392e25" d="M131 207C124 206 118 201 117 195Q129 195 133 203Z"></path>
      <path
        fill="#806447"
        d="M145 201Q155 189 166 171L164 185Q173 180 179 170Q179 185 166 191Q175 191 182 186Q180 194 161 195L148 203ZM138 203C125 192 99 196 98 169Q104 181 111 182Q105 171 110 160Q112 174 118 177Q116 167 124 159Q120 175 125 181Q130 178 133 169Q135 177 128 186L141 200Z"
      ></path>
      <ellipse cx="145" cy="208" rx="2.3" ry="2.3" fill="#1b211e"></ellipse>
      <ellipse cx="145.6" cy="207.5" rx="0.9" ry="0.75" fill="#faf4e5"></ellipse>
      <ellipse cx="166" cy="221.6" rx="2.6" ry="1.8" fill="#392e25"></ellipse>
    </g>
  )
}
