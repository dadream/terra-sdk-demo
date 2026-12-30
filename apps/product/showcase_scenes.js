'use strict'

// The gallery uses small, self-contained landscape prints. Common blocks are
// stamped at different scales. Buildings, terrain and routes are illustrations.
const ink='#0b2c2e', pine='#134440', jade='#276962', sage='#619981', mist='#a7c1a0'
const gold='#f6c674', light='#ffe1a2', red='#de5d37', clay='#933f2b'
const repeat=(count,make)=>Array.from({length:count},(_,i)=>make(i)).join('')
const path=(d,fill,attrs='')=>`<path d="${d}" fill="${fill}" ${attrs}/>`
const line=(d,color,width=1,attrs='')=>path(d,'none',`stroke="${color}" stroke-width="${width}" ${attrs}`)
const sun=(x,y,r,color=light)=>`<circle cx="${x}" cy="${y}" r="${r}" fill="${color}"/>`
const block=(x,y,w,h,color)=>`<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${color}"/>`
const stamp=(name,x,y,s=1)=>
  `<use xlink:href="#${name}" transform="translate(${x} ${y}) scale(${s})"/>`
const shape=(d,fill,texture='etch')=>path(d,fill)+path(d,'url(#'+texture+')')
const ridge=(d,fill,texture)=>shape(d+'V242H-2Z',fill,texture)
const foothill=(d,fill)=>path(d+'V242H-2Z',fill)
const clouds=(x,y,s=1)=>stamp('clouds',x,y,s)
const birds=(x,y,s=1)=>stamp('birds',x,y,s)
const firs=(x,y,s=1)=>stamp('firs',x,y,s)
const pagoda=(x,y,s=1)=>stamp('pagoda',x,y,s)
const gate=(x,y,s=1)=>stamp('gate',x,y,s)
const pin=(x,y,r=6)=>sun(x,y,r+1.5,ink)+sun(x,y,r,light)+sun(x,y,r*.65,red)

function roof(w,h) {
  const a=w/2
  return path(`M${-a} -3Q${-a*.68} 1 ${-a*.28} ${-h}h${a*.56}Q${a*.68} 1 ${a} -3L${a-7} 3H${7-a}Z`,ink)+
    line(`M${-a} -4Q${-a*.68} 1 ${-a*.28} ${-h}h${a*.56}Q${a*.68} 1 ${a} -4M${-a+6} 2h${w-12}`,gold,1.4)
}

const motifs={
  clouds:path('M0 8H64Q69 0 94 4Q117-8 143 2L173 3L150 6H267L221 9H122L89 12H32L73 8Z M155 14H212L176 16Z',light,'opacity=".48"'),
  birds:line('M0 12q6-1 10 3 3-6 9-7M28 4q5-1 9 3 3-5 8-7M48 20q4-1 7 2 2-4 7-5',pine,1.6),
  firs:repeat(4,i=>{
    const x=[1,19,40,56][i],h=[49,77,61,39][i]
    return `<g transform="translate(${x} 0) scale(${h/70})">`+
      path('M-3 2L-2-12H-19L-9-23L-16-21L-7-35L-12-33L-4-47L-8-45L0-70L8-46L4-47L13-33L8-35L17-21L10-23L20-12H3L2 1Z',ink)+
      line('M-15-15L-2-24L-11-23L-2-35L-8-33L-1-47L-4-45L0-65',sage,1.4,'opacity=".62"')+'</g>'
  }),
  sail:path('M-32-4H32L20 1H-20ZM-1-69V-5H1L0-69Z',ink)+path('M4-67L5-8H28Q17-49 4-67Z',gold)+
    path('M-4-49L-5-9H-25Q-21-26-4-49Z',light)+line('M4-52L11-50M4-37L18-35M5-22L24-20',clay,1.2),
  pagoda:line('M0-110v42',ink,2)+sun(0,-103,2,red)+
    repeat(5,i=>`<g transform="translate(0 ${-i*16}) scale(${1-i*.115} 1)">`+
      block(-18,-17,36,17,clay)+block(-18,-17,11,17,red)+line('M-16-14V0M-7-14V0M8-14V0M16-14V0',gold,1.8)+
      block(-4,-10,8,10,ink)+`<g transform="translate(0 -14)">${roof(62,16)}</g></g>`),
  gate:repeat(2,i=>`<g transform="translate(0 ${-i*28}) scale(${i ? .8 : 1} 1)">`+
    block(-52,-27,104,28,clay)+block(-50,-21,100,18,red)+
    repeat(6,j=>block(-46+j*16,-21,12,17,ink)+line(`M${-48+j*16}-24V0`,gold,2))+
    line('M49-24V0M-57-2H57M-54-7H54',gold,2)+
    `<g transform="translate(0 -26)">${roof(144,23)}</g></g>`),
  tower:path('M-20 0L-16-30H16L20 0Z',pine)+path('M-20 0L-16-30H-6L-8 0Z',gold)+
    path('M-19-26V-36h7v5h6v-5h10v5h6v-5h8v10Z',ink)+line('M-18-26h36',gold,2)+
    line('M0-18v7M9-18v7',ink,4),
  town:repeat(10,i=>{
    const x=i*52,y=[0,-10,5,-3,-13,7,-15,-4,-19,-3][i]
    return `<g transform="translate(${x} ${y})">`+path('M-26 30V0L-4-14L27 0V30Z',mist)+block(-4,0,31,30,jade)+
      line('M-31 0L-4-14H24L30 0',ink,5)+line('M-13 8v7M8 6v8M17 6v8',ink,4)+'</g>'
  })
}

function lake(y,color='url(#water)') {
  return block(0,y,480,240-y,color)+line(repeat(64,i=>{
    const row=(i*47)%89
    return `M${i*173%493-12} ${Math.round(y+(240-y)*row/89)}h${5+(i*11)%39}`
  }),light,1.3,'opacity=".49"')
}

// A family of historic prints, from a distant chain of forts to a street
// enclosed by the eaves. The moon gate is drawn last to frame the courtyard.
function border() {
  const wall='M-25 236L74 164L142 178L227 126L266 118L322 74L366 92L429 53L493 24'
  return {
    sky:['#78a69b','#fff0be'],
    art:sun(305,85,50,gold)+clouds(19,68,.8)+birds(175,43,.7)+
      foothill('M0 97L92 70L116 86L200 50L264 90L308 79L340 107L480 51',sage)+
      ridge('M0 72L85 99L150 131L273 78L309 83L413 31L480 18',jade,'grain')+
      foothill('M0 130L82 155L272 100L309 65L364 86L480 16',pine)+
      ridge('M0 181L74 146L125 167L226 120L259 111L322 70L370 89L480 18',ink)+
      line(wall,pine,25)+line(wall,gold,17)+line(wall,clay,10)+
      line(wall,ink,6)+line(wall,gold,6,'stroke-dasharray="3 6"')+
      stamp('tower',431,55,.6)+stamp('tower',323,79,.94)+stamp('tower',225,131,1.3)+
      path('M32 195L48 105H122L136 203Z',jade)+shape('M32 195L48 105L77 106L62 205Z',gold)+
      gate(84,110,.75)+line('M89 123v18M107 123v18',ink,8)+
      foothill('M0 189L102 183L198 217L328 133L384 173L480 108',pine)+
      shape('M-10 240L72 179L100 186L27 240Z',gold)+line('M-6 249L88 183',ink,6)+path('M75 188V169a9 9 0 1 1 18 0v19Z',ink)+
      firs(210,250,1.2)+firs(312,218,.98)+firs(404,262,2.04)
  }
}

function coast() {
  return {
    sky:['#376e6c','#f5cd89'],
    art:sun(383,86,46,light)+clouds(226,95,.76)+birds(248,51)+
      foothill('M0 77L54 106L163 81L248 116L284 105L309 119L346 112L384 125L480 116',jade)+
      lake(124)+stamp('sail',414,164,.46)+stamp('sail',383,155,.24)+
      path('M0 230L231 146L344 167L398 196L298 214L310 242H0Z',ink)+
      path('M134 131L376 178V189L146 157Z',pine)+line('M207 147L364 178',gold,2)+
      repeat(14,i=>block(217+i*11,144+i*2.1,6,8,pine))+
      stamp('tower',340,174,.63)+
      shape('M-10 93L215 118L237 243H0Z',pine)+
      path('M-1 113L219 132L222 143L-1 126Z',ink)+
      repeat(6,i=>line(`M0 ${140+17*i}L222 ${151+16*i}`,sage,.9,'opacity=".48"'))+
      gate(133,117,1.16)+
      path('M86 240V188A39 39 0 0 1 164 188V240Z',ink)+
      path('M101 240V197A31 31 0 0 1 163 197V240Z',gold)+
      line('M80 242V188A45 45 0 1 1 170 188V242M0 125L218 143',gold,2)+
      path('M-3 241L101 226L164 226L258 241Z',sage)+
      path('M121 226L164 226L204 240H84Z',light)+
      firs(7,249,1.34)+firs(207,252,1.1)
  }
}

function moonGate() {
  return {
    sky:['#eeac68','#ffe7a8'],
    art:clouds(103,64,1.2)+
      ridge('M0 82L93 57L143 101L160 92L244 128L366 61L480 91',sage)+
      foothill('M0 130L174 106L229 149L387 106L480 89',jade)+
      pagoda(218,157,1.21)+birds(271,53,.5)+stamp('town',65,159,.73)+
      lake(184)+firs(293,183,1.15)+
      path('M-100-10H600V250H-100ZM131 137a109 109 0 1 0 218 0a109 109 0 1 0 -218 0',ink,'fill-rule="evenodd"')+
      line('M125 137a115 115 0 1 0 230 0a115 115 0 1 0 -230 0M116 137a124 124 0 1 0 248 0a124 124 0 1 0 -248 0',gold,1.3)+
      repeat(26,i=>line('M241 17V7',sage,1.8,`transform="rotate(${i*12-150} 240 137)"`))+
      line('M0 72H72Q53 96 65 138T3 175M7 71Q57 56 89 8M5 202L29 149Q87 91 163 77M0 140L35 119M411 40Q412 122 454 160L473 235M473 110Q455 86 432 111',pine,7)+
      repeat(17,i=>path('M0 0Q-26 5-58-16Q-36-17 0 0Z',i%2?sage:jade,
        `transform="translate(${i%2?451-i*4:35+i*5} ${43+i*8}) rotate(${i*127%360})"`))+
      path('M344 240Q357 205 394 199T481 187V241Z',pine)+
      path('M0 194Q71 178 164 236H340L369 244H0Z',jade)+
      line('M415 0V41',gold,1.5)+sun(415,58,17,red)+line('M407 40H423M407 75H423M415 76V95',gold,3)
  }
}

function oldCity() {
  return {
    sky:['#d36c45','#ffe4a0'],
    art:sun(213,93,44,light)+clouds(23,53,1.5)+birds(268,35,.7)+
      ridge('M0 103L66 77L205 116L324 83L450 119L480 78',sage)+
      pagoda(126,134,1.14)+stamp('town',2,134)+
      gate(240,119,1.01)+block(170,119,140,44,pine)+
      line('M166 118H314M170 128H310',gold,2)+
      path('M224 164V150a16 16 0 1 1 32 0v14Z',gold)+
      path('M0 163H480V240H0Z','#a47b52')+
      path('M224 163L44 240H435L256 163Z',gold)+
      line('M210 168H270M174 177H306M140 190H340M106 212H374M240 240V163M358 240L251 163M119 240L229 163',clay,1.2)+
      repeat(2,i=>`<g transform="translate(${i*480} 0) scale(${i?-1:1} 1)">`+
        path('M0 57L200 144V168L0 225Z',ink)+
        shape('M0 40Q78 111 176 116L202 147L34 112L0 94Z',pine,'grain')+
        line('M0 94L33 110L207 147L172 119M32 112V216M122 132V190M168 141V176',gold,2)+
        [1,.56,.34].map((s,j)=>`<g transform="translate(${[68,141,185][j]} ${[119,135,145][j]}) scale(${s})">`+
          sun(0,17,16,red)+line('M-6 2H6M-6 32H6M0 34V46',gold,3)+'</g>').join('')+'</g>')+
      line('M260 196l-4 9m4-9 6 8',ink,3)+sun(260,179,3,ink)+path('M256 183H264L267 198H253Z',red)
  }
}

function stoneBridge() {
  return {
    sky:['#52928c','#f8ce89'],
    art:clouds(96,54,1.5)+birds(189,25,.86)+
      ridge('M0 45L43 66L78 59L129 85L236 70L292 97L434 66L480 75',mist)+
      foothill('M0 97Q68 68 109 90T218 113T383 98L480 73',jade)+
      pagoda(352,101,.8)+firs(388,136,1.2)+lake(122)+
      shape('M0 118Q240 22 480 118V175H426Q240 22 54 175H0Z',ink,'grain')+
      line('M0 118Q240 22 480 118M0 110Q240 14 480 110M54 175Q240 22 426 175',gold,2)+
      repeat(25,i=>line(`M${20*i} ${119-i*(24-i)/3}v-15`,light,2.1))+
      repeat(2,i=>`<g transform="translate(${i*480} 0) scale(${i?-1:1} 1)">`+
        path('M34 149Q42 96 84 122ZM95 119Q109 94 127 104Z',mist)+
        path('M0 171H65L91 184L0 186Z',ink)+'</g>')+
      path('M55 185Q240 305 426 185Q240 277 55 185',pine,'opacity=".58"')+
      stamp('sail',202,178,.67)+firs(407,241,1.28)+
      line('M16 240Q32 200 28 194M55 242Q35 208 63 199M85 240Q78 214 99 203',ink,2)+
      path('M0 225Q41 219 44 242H0ZM46 211Q59 186 89 192Q81 209 46 211ZM74 236Q137 209 152 225Q136 240 74 236Z',pine)
  }
}

function islands() {
  return {
    sky:['#40657a','#e4aa82'],
    art:sun(313,70,47,light)+clouds(88,69,.65)+clouds(206,84,.99)+
      ridge('M0 65L69 91L130 63L168 93L198 78L272 116L326 94L353 106L469 53L480 62','#6b9183')+
      foothill('M0 99L110 111L166 92L304 124L430 85L480 95','#305555')+
      lake(126)+path('M0 129L26 119L63 125L106 106L130 112L159 92L170 121L197 129L226 155L261 163H0Z',ink)+
      gate(121,124,.74)+firs(13,156,1.17)+firs(166,152,.7)+
      line('M0 164H256M54 169H184M80 175H167M111 182H155',gold,1.3)+
      stamp('sail',328,212,1.28)+stamp('sail',260,171,.56)+
      path('M0 196L69 203L100 226L184 232L203 240H0ZM480 195L445 213L391 241H480Z',ink)+firs(428,238,1.33)
  }
}


// Alpine plates. Cut the river out of the two cliffs before adding the ripples.
function gorge() {
  return {
    sky:['#e5be7e','#489180'],
    art:foothill('M0 70L113 42L147 70L215 25L272 62L346 23L480 98',mist)+
      ridge('M0 36L231 113L287 53L320 62L387 0L480 78',sage)+
      lake(109,'#65d8bb')+
      shape('M0 0H105L198 78L250 107Q182 126 264 145Q318 159 212 209L175 240H0Z',jade)+
      shape('M480 0H393L301 67L254 108Q210 121 283 138Q344 159 274 207L236 240H480Z',pine,'grain')+
      path('M0 0H59L132 121L113 86L147 82L196 111L148 103L191 133L253 158L210 185L0 224Z',pine)+
      path('M34 13L95 66L120 130L96 105L117 151L42 100L81 178L0 150V0Z',ink)+
      path('M468 0L407 61L390 94L414 78L359 169L371 131L323 214L262 228L235 240H480V0Z',ink)+
      path('M434 18L406 72L398 60L359 91L320 124L368 54Z M117 64L147 100L130 90L148 131L89 46Z',sage)+
      line('M249 114Q195 126 274 143Q323 152 259 200L212 237M258 160Q288 167 207 223M290 168Q290 183 252 202',light,1.7)+
      path('M0 196L120 209L151 241H0Z',ink)+firs(5,229,1.47)+firs(81,241,.8)+firs(380,173,1.3)+
      birds(234,45,.68)
  }
}

function taishan() {
  return {
    sky:['#f5d18a','#94b996'],
    art:foothill('M0 86L26 75L66 84L112 43L178 101L326 92L416 18L474 69L480 54',sage)+clouds(27,85)+
      ridge('M0 81L47 108L123 136L202 76L265 80L364 126L413 101L480 40',jade)+
      shape('M0 60L106 157L185 116L238 85L280 85L409 144L480 73V241H0Z',pine,'grain')+
      path('M-1 30L45 69L47 94L66 81L122 146L151 172L190 173L114 241H0Z',ink)+
      path('M480 0L432 49L406 44L367 93L395 82L326 163L367 150L292 222L364 240H480Z',ink)+
      block(211,73,82,23,red)+path('M244 96V87a8 8 0 1 1 16 0v9Z',ink)+
      gate(252,74,.64)+
      path('M245 96L264 96L370 241H107Z',mist)+
      line(repeat(29,i=>{
        const t=i*i/841
        return `M${Math.round(245-138*t)} ${Math.round(96+145*t)}h${Math.round(19+244*t)}`
      }),jade,2)+
      repeat(2,i=>{
        const s=i?1:-1
        return line(`M${254+s*12} 96L${241+s*148} 240`,gold,4)+
          repeat(10,j=>{
            const t=j*j/100,x=254+s*12+t*(136*s-13),y=96+t*144
            return line(`M${x} ${y}v${-5-14*t}`,gold,2+4*t)
          })
      })+
      firs(51,185,1.26)+firs(122,161,.72)+firs(328,144,.76)+firs(396,122,1.14)+
      path('M0 190L102 204L126 232L100 240H0ZM390 218L447 177L480 174V240H376Z',ink)+
      sun(228,157,3.6,ink)+line('M225 179L228 168L234 178M233 165l7 8',ink,3)+
      path('M224 161H233L235 172H221Z',red)
  }
}

function highRoad() {
  const bends='M190 247C131 165 508 204 409 160S93 189 60 155S281 136 302 113Q309 105 252 101'
  return {
    sky:['#43697b','#e2c28a'],
    art:clouds(186,25,1.15)+
      path('M0 113L54 64L73 69L119 24L145 61L186 39L210 60L250 33L278 44L312 8L367 74L403 45L480 104V135H0Z',light)+
      shape('M0 109L61 71L87 93L119 24L128 65L142 61L153 73L186 39L180 73L201 67L209 87L250 43L235 72L257 64L245 83L312 8L299 47L325 33L367 74L403 45L410 73L430 64L480 95V154H0Z','#31555e')+
      path('M0 97L80 76L116 103L177 84L197 111L251 100L302 85L391 112L480 66V159H0Z',jade)+
      ridge('M0 74Q89 80 202 127Q367 119 480 91',sage,'grain')+
      foothill('M0 137Q182 175 272 137Q364 107 480 139',jade)+
      foothill('M0 161Q193 200 340 160L480 139',pine)+
      line(bends,ink,15)+line(bends,gold,9)+line(bends,clay,1.2,'stroke-dasharray="5 5"')+
      line('M197 245Q161 210 355 194',light,3)+
      path('M0 158L108 211L169 241H0ZM480 141L427 209L335 240H480Z',ink)+
      firs(15,228,1.37)+firs(416,237,1.01)+
      block(317,175,34,12,red)+path('M321 175L327 167H342L349 176Z',red)+
      path('M326 174L329 169H335V174ZM337 169H341L346 174H337Z',light)+
      sun(324,187,4,ink)+sun(344,187,4,ink)
  }
}

function huihang() {
  const trail='M360 126Q326 133 340 149Q358 166 262 163Q190 161 201 179Q210 191 174 200L99 241'
  return {
    sky:['#649b90','#ebd6a4'],
    art:foothill('M0 70Q50 40 78 81T127 68Q173 55 207 78L287 38L339 64L378 28L480 57',sage)+
      clouds(146,63,1.2)+
      ridge('M0 43L55 80L110 65L162 116L246 103L305 119L351 82L425 106L480 57',jade)+
      foothill('M0 82L113 127L175 138L231 125L340 143L407 97L480 98',pine)+
      path('M448 240L407 202L369 195L340 170L293 154L316 137L480 101V240Z',sage)+
      line('M343 148Q303 172 389 187T436 245','#96ceb0',11)+
      line(trail,gold,8)+line('M201 179Q210 191 174 200L99 241',gold,14)+
      line('M175 198L96 241',light,23)+line('M155 201l14 9M133 212l14 10M110 223l16 12',clay,1.5)+
      stamp('town',275,129,.46)+stamp('town',5,137,.87)+
      path('M12 183V102H31V95H42V85H86V94H99V107H123V177Z',light)+
      path('M12 183V103H32V95H44V86H65V177Z',mist)+
      line('M8 103H31V94H43V85H88V94H100V106H125M26 120h17M88 119h16M47 154h19',ink,6)+
      block(81,143,21,37,ink)+sun(109,135,6,red)+
      shape('M0 183L120 165L168 195L16 240H0ZM480 154L440 180L412 212L353 240H480Z',ink)+
      firs(1,211,1.02)+firs(390,182,1.44)+firs(326,208,.74)+birds(181,24,.76)
  }
}

function hikers() {
  const walker=`
    <path d="M-5-49L12-30L12 0M-3-44L-13-21L-30-3M5-67L18-45L32-58"
      stroke="${ink}" stroke-width="9" fill="none"/>
    ${line('M32-65L25 0',ink,3)}
    ${path('M-12-75L7-70L7-38H-18Z',red)}
    ${sun(0,-81,8,ink)}
    ${line('M-11-84L13-81',ink,4)}
    ${path('M-22-72L-10-73L-10-42H-23Z',gold)}
    ${line('M-23-67L-10-66M-20-53L-10-53',clay,2)}
  `
  return {
    sky:['#4f817d','#ffc87e'],
    art:sun(364,79,33,light)+
      ridge('M0 91L44 64L98 81L173 115L218 75L243 82L284 48L332 94L398 116L480 38',sage)+
      foothill('M0 82L123 136L251 98L302 150L381 121L415 133L480 69',jade)+
      path('M308 146Q346 148 321 153Q292 161 256 164L232 215L387 175L368 154L410 147Z',mist)+
      shape('M480 102L416 119L380 157L294 177L224 241H480Z',pine,'grain')+
      foothill('M0 81L127 143L228 161L281 196L400 228L480 212',pine)+
      path('M0 172H123L180 158L200 158L245 180L226 207L300 240H0Z',ink)+
      line('M25 174H124L180 159L200 159L226 174',gold,2)+
      `<g transform="translate(193 158) scale(.71)">${walker}</g>
       <g transform="translate(134 174) scale(1.12)">${walker}</g>`+
      firs(6,201,1.53)+firs(412,244,1.12)+birds(259,19,.75)
  }
}

function cyclist() {
  const slope='M-3 240L483 101'
  return {
    sky:['#38807a','#f9bf6c'],
    art:sun(262,111,86,light)+
      foothill('M0 85L96 60L154 116L232 144L282 118L315 123L410 70L480 111',sage)+
      ridge('M0 76L53 78L174 178L304 151L392 100L462 86L480 98',jade)+
      firs(2,174,1.43)+firs(69,193,1.06)+firs(371,137,1.2)+firs(441,134,1.8)+
      foothill(slope,ink)+line(slope,gold,5)+
      line('M74 230L485 113',gold,1,'stroke-dasharray="25 10"')+
      `<g transform="translate(265 161) rotate(-16)" stroke="${ink}" fill="none">
        ${repeat(2,i=>`<g transform="translate(${i?42:-42} -27)">
          <circle r="26" stroke-width="5"/><circle r="23" stroke="${gold}"/>
          ${repeat(6,j=>`<path d="M0-23V23" transform="rotate(${30*j})"/>`)}
        </g>`)}
        <path stroke-width="5" d="M42-27L23-69L33-73L38-68M-42-27H-5L29-56H-18L-42-27M-5-27L-24-66M-31-66h15"/>
        <path stroke-width="7" d="M-18-69L-28-51L-10-37M-17-71L6-58L-3-24M5-91L16-76L32-73"/>
        <path d="M-25-74Q-18-92 2-100L12-88L-12-66Z" fill="${red}" stroke-width="2"/>
        <circle cx="16" cy="-102" r="10" fill="${ink}"/><path d="M5-102Q4-119 26-112L31-104Z" fill="${red}" stroke-width="2"/>
      </g>`+firs(41,256,1.72)+birds(124,29,.67)
  }
}

function skyline() {
  // Hand-letter the three tags so the small print is independent of local fonts.
  const snow='#d5ead9',ice='#7bcabe'
  const tag=(x,y,name,height,active=false)=>{
    const c=active?gold:ice,w=active?53:45,end=active?59:47
    return line(`M${x} ${y}v-20`,light,1.5)+sun(x,y,4,ink)+sun(x,y,2.7,c)+
      `<g transform="translate(${x} ${y-21}) rotate(-26) scale(.90)">`+
      path(`M0-10H${w}V10H0A10 10 0 1 1 0-10Z`,ink)+
      path(`M${w} -10h${end}a10 10 0 0 1 0 20h-${end}Z`,c)+
      line(name,snow,1.6)+line(height,ink,1.6,`transform="translate(${w+6} 0)"`)+
      line('M0 5V-1M0 0Q4-3 4 1V5M4 0Q8-3 8 1V5',ink,1.6,`transform="translate(${w+end-3} 0)"`)+'</g>'
  }
  const crest='M0 124L25 114L32 115L53 100L73 87L88 96L100 112L116 119L138 97L154 93L171 106L181 106L205 128L222 123L239 106L254 117L280 98L289 97L303 106L318 100L331 108L346 101L356 93L363 83L392 96L406 105L426 108L453 126L480 116'
  return {
    sky:['#204653','#9bbdad'],
    art:sun(292,108,53,gold)+clouds(207,80,.87)+clouds(-65,106,.9)+birds(243,30,.55)+
      foothill('M0 122L56 103L107 119L128 96L142 101L190 99L203 115L219 108L235 115L271 92L316 113L360 91L407 110L480 90',sage)+
      ridge(crest,pine)+
      path('M16 133L73 87L58 116L65 111L55 138L84 112L88 96L100 112L91 106L79 136L49 151Z M101 139L138 97L154 93L146 105L133 109L135 115L123 122Z M154 93L171 106H181L205 128L172 112L159 112Z M201 147L239 106L233 124L218 132L226 132Z M247 134L280 98L289 97L279 113L272 110L260 128Z M297 116L318 100L331 108L316 106L304 112Z',snow)+
      shape('M277 164L331 108L346 101L356 93L363 83L354 109L345 111L347 116L319 145L325 129Z',snow,'grain')+
      path('M363 83L392 96L406 105L426 108L453 126L418 112L406 115L392 105L385 105Z M356 116L363 83L369 111L354 134L356 125L335 146Z',ice)+
      line(crest,light,1.5)+
      ridge('M0 145L58 137L95 152L138 126L173 137L205 134L243 157L280 132L313 147L343 126L403 139L480 125',jade,'grain')+
      clouds(-62,141,1.03)+clouds(197,151,1.28)+
      foothill('M0 167Q65 143 150 170T293 171Q364 137 480 168',pine)+
      ridge('M0 144Q62 154 138 186T292 193Q390 161 480 172',jade)+
      line('M0 144Q62 154 138 186T292 193Q390 161 480 172',gold,1.5)+
      foothill('M0 162Q99 184 193 206T370 205Q440 180 480 191',ink)+
      firs(6,243,1.25)+firs(69,228,.54)+firs(384,245,.6)+firs(421,254,1.1)+
      line('M155 240a101 101 0 0 1 170 0',sage,2)+
      repeat(19,i=>line(`M240 198v${i%3 ? 5 : 12}`,light,1.6,`transform="rotate(${(i-9)*6} 240 294)"`))+
      path('M231 189H249L240 206Z',red)+
      // Jiazi 6540, Edgar 6618 and Gongga 7508.9 m.
      tag(73,87,'M0 2Q0 5 3 5T6 2V-5H2M10-5H15M12.5-5V5M10 5H15M18 5L21-5L24 5M19 2H23M27-5H33L27 5H33M36-5H41M38.5-5V5M36 5H41',
        'M5-5Q0-5 0 1V3Q0 5 3 5T6 2T0 1M14-5H9V0H12Q15 0 15 2.5T9 4M23 5V-5L17 2H25M28-2Q28-5 31-5T34-2V2Q34 5 31 5T28 2Z')+
      tag(154,93,'M6-5H0V5H6M0 0H5M10-5V5H12Q16 5 16 0T12-5ZM25-4Q19-7 19 0T25 4V0H23M28 5L31-5L34 5M29 2H33M37 5V-5H40Q43-5 43-2.5T40 0H37M40 0L43 5',
        'M5-5Q0-5 0 1V3Q0 5 3 5T6 2T0 1M14-5Q9-5 9 1V3Q9 5 12 5T15 2T9 1M19-3L22-5V5M19 5H25M31 0C27 0 27-5 31-5S35 0 31 0C27 0 27 5 31 5S35 0 31 0Z')+
      tag(363,83,'M6-4Q0-7 0 0T6 4V0H4M9-2Q9-5 12-5T15-2V2Q15 5 12 5T9 2ZM18 5V-5L24 5V-5M33-4Q27-7 27 0T33 4V0H31M42-4Q36-7 36 0T42 4V0H40M45 5L48-5L51 5M46 2H50',
        'M0-5H6L2 5M14-5H9V0H12Q15 0 15 2.5T9 4M18-2Q18-5 21-5T24-2V2Q24 5 21 5T18 2ZM30 0C26 0 26-5 30-5S34 0 30 0C26 0 26 5 30 5S34 0 30 0ZM36 4.7V5M40 5Q46 5 46-2Q46-5 43-5T40-2T46-1',true)
  }
}


// Survey illustrations. The folded map and contour loops are deliberately
// schematic, so the artwork doesn't imply a boundary or a planned route.
function places() {
  const fold='M30 186L139 139L224 179L347 124L454 146L422 41L329 23L218 65L145 39L66 73Z'
  const marker=(x,y,s)=>`<g transform="translate(${x} ${y}) scale(${s})">`+
    line('M-17 0a17 5 0 1 0 34 0a17 5 0 1 0 -34 0',light,3)+
    path('M0-3Q-24-34-24-45A24 24 0 1 1 24-45Q24-34 0-3Z',red,`stroke="${ink}" stroke-width="2"`)+
    sun(0,-46,10,light)+'</g>'
  return {
    sky:[jade,ink],
    art:clouds(82,44,.46)+clouds(239,10,.79)+birds(393,12,.44)+
      path('M31 191L137 159L226 199L348 151L456 155L438 164L328 160L224 224L123 164Z',ink)+
      path(fold,light,'transform="translate(0 16)"')+
      path(fold,mist,`stroke="${gold}" stroke-width="4"`)+
      shape('M139 139L145 39L218 65L224 179Z',sage)+
      shape('M347 124L329 23L422 41L454 146Z',sage)+
      path('M40 155L68 141L99 147L116 128L140 132L159 117L186 126L193 142L224 159L259 149L264 161L224 179L139 139L30 186Z',jade)+
      line('M46 136L95 119L140 121L220 132L276 90L340 96L435 102M100 153L121 87L146 65L200 136L224 148L265 110L342 102L377 131M328 122L316 90L331 62L425 58',light,4)+
      line('M227 70Q237 111 288 93T371 94L419 138M335 96L379 75L431 76',jade,10)+
      line('M227 70Q237 111 288 93T371 94L419 138M335 96L379 75L431 76',mist,2.6)+
      repeat(7,i=>path('M-15 0L0-22L16 0Z',pine,`transform="translate(${[77,94,111,150,162,306,321][i]} ${[106,99,105,90,94,75,71][i]})"`))+
      firs(83,124,.36)+firs(297,121,.43)+firs(397,85,.4)+
      line('M139 139L145 39M224 179L218 65M347 124L329 23',light,1.6)+
      marker(126,123,.7)+marker(379,103,.82)+marker(239,131,1.52)+
      line('M85 184L129 165L224 208L307 168',gold,2,'stroke-dasharray="4 7"')
  }
}

function gpx() {
  const loop='M-91 21Q-80-4-70-34T-15-55Q12-49 33-66T71-42Q80-15 95 1T68 28Q38 28 26 55T-45 55Q-105 49-91 21Z'
  const summit=(x,y,s,angle)=>`<g transform="translate(${x} ${y}) scale(${s}) rotate(${angle})">`+
    repeat(12,i=>path(loop,i===0?pine:i===6?jade:'none',
      `transform="scale(${(13-i)/10})" stroke="${i%4?sage:mist}" stroke-width="${(10/(13-i)/s).toFixed(2)}"`))+'</g>'
  const route='M68 190Q76 138 128 145T195 123L179 96Q171 75 192 83L227 105Q249 123 240 141T263 168Q277 171 302 132T356 95T404 51'
  return {
    sky:[pine,ink],
    art:summit(101,27,1.06,12)+summit(411,202,1.55,-26)+summit(77,231,1.41,-18)+
      summit(301,9,.99,-10)+
      line('M-9 108Q39 91 75 113T141 125T191 161Q215 185 274 187T305 247M320 79Q336 120 259 135T194 165','#5dada1',6)+
      firs(132,218,.56)+firs(316,213,.72)+firs(384,158,.62)+firs(62,65,.56)+
      line(route,ink,11)+line(route,gold,5)+line(route,light,2,'stroke-dasharray="6 7"')+
      pin(68,190,8)+pin(404,51,8)+
      path('M209 120L251 113L231 153L228 128Z',red,`stroke="${light}" stroke-width="2"`)+
      line('M228 128L250 114',light,2)
  }
}

function transect() {
  const edge='M40 130L87 115L125 70L169 110L194 104L226 151L241 151L292 101L315 107L347 64L390 101'
  return {
    sky:['#3a766f',ink],
    art:clouds(85,19,.81)+clouds(215,54,1.08)+birds(395,33,.89)+
      path('M40 130L126 55L155 78L207 37L253 100L300 45L340 57L369 24L440 76L390 101Z',mist)+
      path('M40 130L126 55L121 90L164 77L190 90L207 37L256 86L271 75L300 45L300 91L369 24L440 76L390 101L239 169Z',sage)+
      shape('M40 130L125 70L164 77L194 104L232 85L264 132L315 107L347 64L369 24L440 76L390 101L240 168Z',jade)+
      path('M40 130L87 115L125 70L125 88L169 110L194 104L226 151L252 129L292 101L315 107L347 64L363 89L389 101L237 189Z',pine)+
      line('M261 81L272 98L255 114L266 128L233 152','#68ddd0',7)+
      line('M126 55L155 78L207 37L228 66M300 45L340 57L369 24L416 59',light,2)+
      firs(104,108,.49)+firs(289,93,.52)+firs(366,80,.47)+
      path('M390 101L440 76V150L390 190Z',jade)+
      line('M391 134L440 103M391 156L440 124',sage,5)+
      shape(edge+'V190L239 218L40 190Z',clay,'grain')+
      path('M40 149Q75 163 111 130T178 140T274 154Q339 123 390 119V190L239 218L40 190Z',gold)+
      shape('M40 173Q76 181 116 155T196 169T295 172Q332 150 390 144V190L239 218L40 190Z',jade,'grain')+
      path('M40 185Q94 184 128 176T197 184T286 191Q349 171 390 160V190L239 218L40 190Z',ink)+
      line(edge,light,3)+line('M40 130V190L239 218L390 190V101',gold,1.5)+
      pin(40,130)+pin(390,101)
  }
}

function comparison() {
  // Both grids use one broad peak. An offset separates the two colored profiles.
  const point=(i,j,coarse)=>{
    const a=i/11,b=j/8
    const summit=Math.exp(-((a*a*9)+(b*b*5)))
    const spur=Math.exp(-(((a-.51)**2*16)+((b+.33)**2*13)))
    const z=120*summit+(coarse?63:76)*spur+9*Math.cos(7*a+4*b)
    return [Math.round(240+a*164+b*61), Math.round(162+b*48-a*12-z)]
  }
  const row=(j,coarse)=>'M'+repeat(23,i=>(i?'L':'')+point(i-11,j,coarse))
  return {
    sky:[pine,ink],
    art:repeat(17,index=>{
      const j=index-8,coarse=j<0
      const d=row(j,coarse)
      const color=coarse?mist:'#74c4ac'
      return (j===-8?'':path(d+'L'+repeat(23,i=>point(11-i,j-1,coarse)+' '),coarse?jade:pine))+
        line(d,color,1.1)+
        (j===-8?'':line(repeat(23,i=>'M'+point(i-11,j-1,coarse)+'L'+point(i-11,j,coarse)),color,1))
    })+
      line(row(-1,true),ink,7)+line(row(-1,true),red,4)+line(row(1,false),gold,4)+
      pin(...point(0,-1,true),5)+pin(...point(0,1,false),5)
  }
}

const scenes={
  'collection-passes':border,
  'collection-cities':moonGate,
  'collection-hiking':hikers,
  places,
  taishan,
  passes:coast,
  gorge,
  'historic-cities':oldCity,
  'heritage-sites':stoneBridge,
  attractions:islands,
  'ancient-trails':huihang,
  'sichuan-drive':highRoad,
  gpx,
  transect,
  cycling:cyclist,
  skyline,
  'dem-study':comparison
}

module.exports = {scenes, motifs}
