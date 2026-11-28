window.app = window.app || {};

(function() {
    const CONSEJO_TOPICS = {
    "DEEP": {
        "label": "🍷 Filosofía de Bar",
        "questions": [
            "¿Preferirías ser recordado por algo malo o olvidado por completo?",
            "¿Qué parte de tu personalidad finges?",
            "¿Cuál es tu mayor inseguridad?",
            "¿Te consideras una buena persona realmente?",
            "¿Qué cambiarías de tu infancia?",
            "¿A quién envidias en secreto?",
            "¿Qué es lo que más miedo te da perder?",
            "¿Qué verdad sobre ti casi nadie sabe?",
            "¿Crees que mereces la vida que tienes?",
            "¿Qué te hace sentir pequeño?",
            "¿Has traicionado tus propios valores alguna vez?",
            "¿Qué harías si supieras que no puedes fallar?",
            "¿Te da miedo la soledad o el silencio?",
            "¿Qué opinas que la gente piensa de ti?",
            "¿Cuál es tu mayor arrepentimiento?",
            "¿Qué harías diferente si nacieras otra vez?",
            "¿Qué te impide ser completamente feliz?",
            "¿Te quieres a ti mismo de verdad?",
            "¿Qué parte de tu pasado borrarías?",
            "¿Qué mentira te dices para dormir tranquilo?",
            "¿Qué persona te cambió para siempre?",
            "¿Qué es el éxito para ti realmente?",
            "¿Te has sentido fracasado?",
            "¿Qué sacrificio no estarías dispuesto a hacer?",
            "¿Qué secreto te pesa todavía?",
            "¿Has amado más de lo que te han amado?",
            "¿Perdonas fácilmente o acumulas rencor?",
            "¿Qué te gustaría que dijeran en tu funeral?",
            "¿Qué te hace sentir vivo?",
            "¿Te asusta el paso del tiempo?",
            "¿Cuál es tu mayor contradicción?",
            "¿Qué cambiarías de la sociedad actual?",
            "¿Qué harías si nadie pudiera juzgarte?",
            "¿Te has sentido reemplazable?",
            "¿Cuál es tu mayor miedo irracional?",
            "¿Crees en el destino?",
            "¿Te has autosaboteado?",
            "¿Qué es lo más egoísta que has hecho?",
            "¿Qué parte de ti ocultas siempre?",
            "¿Qué te gustaría confesar ahora mismo?",
            "¿Qué valoras más: lealtad o sinceridad?",
            "¿Qué relación te marcó negativamente?",
            "¿Has roto el corazón de alguien?",
            "¿Qué te hace sentir orgulloso?",
            "¿Qué hábito odias de ti?",
            "¿Te comparas constantemente?",
            "¿Qué significa libertad para ti?",
            "¿Qué cambiarías de tu personalidad?",
            "¿Te perdonas tus errores?",
            "¿Qué te gustaría entender mejor de ti?"
        ]
    },
    "DILEMA": {
        "label": "⚖️ Dilemas Morales",
        "questions": [
            "¿Mentir para proteger a alguien o decir la verdad y destruirlo?",
            "¿Salvar a tu mejor amigo culpable o entregar justicia?",
            "¿Ser rico pero odiado o pobre pero amado?",
            "¿Renunciar a tus sueños por tu familia?",
            "¿Vivir sin internet o sin amigos?",
            "¿Traicionar para sobrevivir?",
            "¿Borrar una mala decisión o aprender de ella?",
            "¿Ser feliz sin saberlo o infeliz sabiendo la verdad?",
            "¿Amor intenso pero corto o estable pero aburrido?",
            "¿Decir siempre lo que piensas o callar para evitar conflictos?",
            "¿Volver con tu ex sabiendo que saldrá mal?",
            "¿Elegir pasión o estabilidad?",
            "¿Ser el villano en la historia de alguien?",
            "¿Perder tu orgullo o perder a alguien?",
            "¿Vivir eternamente solo o 30 años acompañado?",
            "¿Tener razón o mantener la paz?",
            "¿Sacrificar tu felicidad por la de otro?",
            "¿Denunciar a un amigo por algo grave?",
            "¿Guardar un secreto que daña?",
            "¿Ser completamente honesto siempre?",
            "¿Aceptar dinero sucio para una buena causa?",
            "¿Salvar a un culpable o dejar morir a un inocente por error?",
            "¿Cambiar tu pasado o conocer tu futuro?",
            "¿Dejar tu país por amor?",
            "¿Abandonar un sueño imposible?",
            "¿Elegir entre tus padres?",
            "¿Salvar tu reputación o tu conciencia?",
            "¿Ser amado o respetado?",
            "¿Vivir cómodo pero mediocre o arriesgar y fallar?",
            "¿Perder el amor de tu vida o tu mejor amigo?",
            "¿Confesar algo que arruina todo?",
            "¿Ser completamente libre pero solo?",
            "¿Casarte sin amor por estabilidad?",
            "¿Traicionar por dinero?",
            "¿Aceptar un error que no cometiste?",
            "¿Perdonar una gran traición?",
            "¿Arruinar tu carrera por amor?",
            "¿Elegir entre pasión o seguridad?",
            "¿Decir una verdad que duele?",
            "¿Ser vulnerable o parecer fuerte?",
            "¿Vivir sabiendo una verdad horrible?",
            "¿Tener hijos sabiendo el mundo que viene?",
            "¿Renunciar a tu vocación?",
            "¿Aceptar un trato injusto?",
            "¿Dejar ir o insistir?",
            "¿Romper una promesa por algo mayor?",
            "¿Priorizarte o priorizar siempre a otros?",
            "¿Elegir corazón o cabeza?",
            "¿Callar una injusticia?"
        ]
    },
    "CALIENTE": {
        "label": "🔥 Salseo / +18",
        "questions": [
            "¿Te han pillado en una situación vergonzosa?",
            "¿Te atrae alguien aquí ahora mismo?",
            "¿Has fingido interés por alguien?",
            "¿Qué es lo más tóxico que has hecho en pareja?",
            "¿Has revisado el móvil de alguien?",
            "¿Te han roto el corazón o lo has roto tú?",
            "¿Te arrepientes de alguna relación?",
            "¿Qué es lo más impulsivo que has hecho por atracción?",
            "¿Te has enamorado de alguien prohibido?",
            "¿Qué es lo más celoso que has sido?",
            "¿Has mentido sobre tu pasado amoroso?",
            "¿Te han gustado dos personas a la vez?",
            "¿Has usado a alguien para olvidar a otra persona?",
            "¿Qué red flag ignoraste?",
            "¿Te atraen más las personalidades o el físico?",
            "¿Te han rechazado duramente?",
            "¿Has rechazado cruelmente?",
            "¿Te ha gustado la pareja de un amigo?",
            "¿Has sentido obsesión por alguien?",
            "¿Te han comparado con un ex?",
            "¿Has comparado a tu pareja con otra persona?",
            "¿Te has quedado por miedo a estar solo?",
            "¿Has tenido una relación secreta?",
            "¿Te han mentido gravemente en pareja?",
            "¿Has hecho ghosting?",
            "¿Te han hecho ghosting?",
            "¿Has vuelto por costumbre?",
            "¿Te consideras celoso?",
            "¿Te gusta provocar celos?",
            "¿Has tenido una cita que salió desastrosa?",
            "¿Te arrepientes de alguien que dejaste ir?",
            "¿Te ha gustado alguien mucho mayor?",
            "¿Mucho menor?",
            "¿Has confundido deseo con amor?",
            "¿Has tenido una fantasía con alguien inesperado?",
            "¿Te atrae más lo prohibido?",
            "¿Has jugado con los sentimientos de alguien?",
            "¿Te han utilizado?",
            "¿Has dicho “te quiero” sin sentirlo?",
            "¿Te han dicho “te quiero” sin sentirlo?",
            "¿Te enamoras rápido?",
            "¿Has sido dependiente emocionalmente?",
            "¿Te da miedo el compromiso?",
            "¿Te aburren las relaciones largas?",
            "¿Has idealizado demasiado a alguien?",
            "¿Te han idealizado a ti?",
            "¿Te atraen más las personas difíciles?"
        ]
    },
    "4AM": {
        "label": "🌌 Conversaciones a las 4 A.M.",
        "questions": [
            "¿Y si todo lo que recuerdas nunca ocurrió realmente?",
            "¿Somos la misma persona que éramos hace 10 años?",
            "Si el universo no tiene propósito, ¿deberíamos tenerlo nosotros?",
            "¿La conciencia es un accidente o algo inevitable?",
            "¿Y si el libre albedrío es solo una ilusión química?",
            "¿Preferirías vivir en una mentira feliz o en una verdad dolorosa?",
            "¿Qué significa realmente existir?",
            "Si pudieras observar tu vida como espectador, ¿te caerías bien?",
            "¿El amor es una construcción social o algo trascendental?",
            "¿El tiempo existe o es una forma de medir el cambio?",
            "¿Somos nuestros pensamientos o quien los observa?",
            "¿Y si la muerte es simplemente despertar en otro plano?",
            "¿Puede haber moral objetiva sin religión?",
            "¿Qué nos hace “yo” y no otra persona?",
            "¿El sufrimiento tiene algún propósito real?",
            "Si borráramos todos los recuerdos, ¿seguirías siendo tú?",
            "¿Qué pesa más: lo que hiciste o lo que no te atreviste a hacer?",
            "¿Y si estamos viviendo el recuerdo de alguien más?",
            "¿La realidad depende de quien la percibe?",
            "¿La inteligencia artificial podría llegar a tener alma?",
            "¿Qué significa realmente perdonar?",
            "¿Somos más libres de lo que creemos o menos?",
            "¿La felicidad es un estado o una decisión?",
            "¿El universo nos debe algo?",
            "¿Qué da más miedo: no significar nada o significarlo todo?",
            "¿El caos gobierna más que el orden?",
            "¿Y si el sentido de la vida es simplemente experimentarla?",
            "¿Qué nos diferencia realmente de los animales?",
            "¿Existe el bien sin el mal?",
            "¿Qué pasaría si mañana despertaras en otro cuerpo?",
            "¿La identidad es estable o cambia constantemente?",
            "¿El recuerdo es más real que el presente?",
            "¿Qué es más fuerte: la razón o la emoción?",
            "¿El destino se construye o se descubre?",
            "¿Y si el universo es consciente de sí mismo a través de nosotros?",
            "¿La soledad es ausencia de otros o desconexión interior?",
            "¿Puede alguien conocerse completamente?",
            "¿Somos protagonistas o extras en la historia del mundo?",
            "¿Qué ocurriría si todos dijéramos exactamente lo que pensamos?",
            "¿La muerte le da valor a la vida?",
            "¿Qué sería de ti sin tu historia?",
            "¿La realidad es objetiva o una interpretación colectiva?",
            "¿El miedo nos limita o nos protege?",
            "¿Es posible amar sin poseer?",
            "¿Cuánto de lo que somos es elección y cuánto circunstancia?",
            "¿La memoria crea identidad o la identidad crea memoria?",
            "¿Puede el ser humano evolucionar moralmente?",
            "¿Estamos destinados a repetir nuestros errores como especie?",
            "¿Qué es más real: lo que sentimos o lo que pensamos?",
            "¿Y si esta no es la primera vez que vivimos esta vida?"
        ]
    }
};
    const STORAGE_KEY = 'arcade_consejo_sabios';

    app.consejo = {
        names: [],
        decks: {},

        init: () => {
            try {
                const raw = localStorage.getItem(STORAGE_KEY);
                const parsed = raw ? JSON.parse(raw) : [];
                app.consejo.names = Array.isArray(parsed) ? parsed.filter(x => typeof x === 'string' && x.trim()) : [];
            } catch (e) {
                app.consejo.names = [];
            }

            const sel = document.getElementById('consejoTopicSelect');
            if (sel && sel.options.length === 0) {
                sel.innerHTML = Object.keys(CONSEJO_TOPICS)
                    .map(k => `<option value="${k}">${CONSEJO_TOPICS[k].label}</option>`)
                    .join('');
            }
            app.consejo.renderNames();
        },

        saveNames: () => {
            try {
                localStorage.setItem(STORAGE_KEY, JSON.stringify(app.consejo.names));
            } catch (e) {}
            app.consejo.renderNames();
        },

        renderNames: () => {
            const list = document.getElementById('consejoNamesList');
            if (!list) return;
            list.innerHTML = '';
            if (app.consejo.names.length === 0) {
                const empty = document.createElement('span');
                empty.style.cssText = 'font-size:0.8em; color:var(--text-muted); font-style:italic;';
                empty.textContent = 'Añade los nombres de los sabios presentes...';
                list.appendChild(empty);
                return;
            }
            app.consejo.names.forEach((name, idx) => {
                const pill = document.createElement('span');
                pill.style.cssText = 'display:inline-flex; align-items:center; gap:6px; padding:5px 11px; border-radius:999px; background:var(--glass-subsurface); border:1px solid var(--border-card); font-size:0.88em; font-weight:bold;';

                const label = document.createElement('span');
                label.textContent = name;

                const delBtn = document.createElement('button');
                delBtn.type = 'button';
                delBtn.textContent = '✕';
                delBtn.style.cssText = 'background:none; border:none; color:var(--accent-red); font-weight:900; cursor:pointer; padding:0 2px; box-shadow:none;';
                delBtn.onclick = () => app.consejo.removeName(idx);

                pill.appendChild(label);
                pill.appendChild(delBtn);
                list.appendChild(pill);
            });
        },

        addName: () => {
            const inp = document.getElementById('consejoNameInput');
            if (!inp) return;
            const val = inp.value.trim().slice(0, 32);
            if (val && !app.consejo.names.some(n => n.toLowerCase() === val.toLowerCase())) {
                app.consejo.names.push(val);
                app.consejo.saveNames();
            }
            inp.value = '';
            inp.focus();
        },

        removeName: (idxOrName) => {
            if (typeof idxOrName === 'number') {
                app.consejo.names.splice(idxOrName, 1);
            } else {
                app.consejo.names = app.consejo.names.filter(n => n !== idxOrName);
            }
            app.consejo.saveNames();
        },

        spinQuestion: () => {
            const sel = document.getElementById('consejoTopicSelect');
            const cat = (sel && CONSEJO_TOPICS[sel.value]) ? sel.value : 'DEEP';
            if (!app.consejo.decks[cat] || app.consejo.decks[cat].length === 0) {
                const copy = [...CONSEJO_TOPICS[cat].questions];
                for (let i = copy.length - 1; i > 0; i--) {
                    const j = Math.floor(Math.random() * (i + 1));
                    [copy[i], copy[j]] = [copy[j], copy[i]];
                }
                app.consejo.decks[cat] = copy;
            }
            const randomQ = app.consejo.decks[cat].pop();

            const resArea = document.getElementById('consejoResultArea');
            const qCard = document.getElementById('consejoQuestionCard');
            const qText = document.getElementById('consejoQuestionText');
            if (resArea) resArea.classList.remove('hidden');
            if (qCard) qCard.classList.remove('hidden');
            if (qText) {
                qText.innerText = randomQ;
                qText.style.opacity = 0;
                setTimeout(() => { qText.style.opacity = 1; }, 120);
            }
        },

        spinPlayer: () => {
            if (app.consejo.names.length === 0) {
                alert('Añade al menos un nombre a la lista de Sabios primero.');
                return;
            }
            const randomP = app.consejo.names[Math.floor(Math.random() * app.consejo.names.length)];
            const resArea = document.getElementById('consejoResultArea');
            const pCard = document.getElementById('consejoPlayerCard');
            const pText = document.getElementById('consejoPlayerText');
            if (resArea) resArea.classList.remove('hidden');
            if (pCard) pCard.classList.remove('hidden');
            if (pText) pText.innerText = randomP;
        }
    };
})();
