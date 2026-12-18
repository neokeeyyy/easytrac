/* EasyTrac CALM UI: one last, shared layer over each feature's legacy styles.
   Keeps the whole sidebar readable, flat and quiet without touching feature logic. */
(function () {
  'use strict';
  var ET = globalThis.EasyTrac;
  if (typeof document === 'undefined' || !ET || !ET.ui || !ET.ui.style) return;

  var CSS =
    /* Traspasos: readable type, no tiny uppercase labels, quieter buttons. */
    '#shub-root .st-kicker{font:400 12px/1.4 var(--ui-font);letter-spacing:0;text-transform:none;}' +
    '#shub-root .st-sub{font:400 12px/1.4 var(--ui-font);opacity:1;color:var(--ui-muted);}' +
    '#shub-root .st-hero h2,#shub-root .st-section-head h2{font:400 20px/1.25 var(--ui-font);letter-spacing:0;}' +
    '#shub-root .st-hero p,#shub-root .st-help,#shub-root .st-note{font:400 13px/1.5 var(--ui-font);color:var(--ui-muted);}' +
    '#shub-root .st-pill{font:400 12px/1.2 var(--ui-font);letter-spacing:0;text-transform:none;padding:4px 7px;border-color:var(--ui-border-input);background:var(--ui-bg);color:var(--ui-muted);}' +
    '#shub-root .st-field{font:400 12px/1.4 var(--ui-font);letter-spacing:0;text-transform:none;color:var(--ui-muted);}' +
    '#shub-root .st-field input,#shub-root .st-field select,#shub-root .st-field textarea{font:400 13px/1.45 var(--ui-font);border-color:var(--ui-border-input);color:var(--ui-fg);background:var(--ui-bg);}' +
    '#shub-root .st-actions button,#shub-root .st-row button,#shub-root .st-inline-actions button{font:400 13px/1 var(--ui-font);padding:7px 11px;background:var(--ui-bg);border-color:var(--ui-border-input);color:var(--ui-fg);}' +
    '#shub-root .st-actions button:hover:not(:disabled),#shub-root .st-row button:hover:not(:disabled),#shub-root .st-inline-actions button:hover:not(:disabled){background:var(--ui-border);}' +
    '#shub-root .st-big{padding:9px 14px;font-size:13px;}' +
    '#shub-root .st-primary{background:var(--ui-primary);border-color:var(--ui-primary);color:#fff !important;text-shadow:none;}' +
    '#shub-root .st-primary:hover:not(:disabled){background:var(--ui-primary-hover);}' +
    '#shub-root .st-danger{background:var(--ui-bg);border-color:var(--ui-danger);color:var(--ui-danger);text-shadow:none;}' +
    '#shub-root .st-danger:hover:not(:disabled){background:var(--ui-err-bg);}' +
    '#shub-root .st-tabs button{font-size:13px;color:var(--ui-muted);padding:9px 10px;}' +
    '#shub-root .st-tabs button.is-active{color:var(--ui-fg);border-bottom-color:var(--ui-fg);}' +
    '#shub-root .st-table-wrap th{font:400 12px/1.3 var(--ui-font);letter-spacing:0;text-transform:none;color:var(--ui-muted);}' +
    '#shub-root .st-table-wrap td{font:400 13px/1.45 var(--ui-font);}' +
    '#shub-root .st-wire-head strong{font:400 12px/1.3 var(--ui-font);letter-spacing:0;text-transform:none;color:var(--ui-muted);}' +
    '#shub-root .st-wire-sub,#shub-root .st-wire-label small{font:400 12px/1.4 var(--ui-font);color:var(--ui-muted);}' +
    '#shub-root .st-wire-label{font:400 13px/1.4 var(--ui-font);}' +
    '#shub-root .st-log,#shub-root .st-pre{font:400 12px/1.55 var(--ui-font);background:var(--ui-border);color:var(--ui-fg);}' +
    '#shub-root .st-details summary{font:400 13px/1.4 var(--ui-font);letter-spacing:0;text-transform:none;}' +
    '#shub-root .st-badge{font:400 12px/20px var(--ui-font);}' +
    '#shub-root .st-warn{font:400 13px/1.5 var(--ui-font);}' +
    '#shub-root .st-map-name,#shub-root .st-summary-line,#shub-root .st-group{font:400 13px/1.4 var(--ui-font);}' +
    '#shub-root .st-card{padding:12px;border-color:var(--ui-border);}' +
    /* Acuses: 10px text and 24px rows were too dense to read comfortably. */
    '#shub-root #sa-panel{font:400 13px/1.43 var(--ui-font);}' +
    '#shub-root #sa-panel .sa-lb{font-size:12px;line-height:28px;}' +
    '#shub-root #sa-panel .sa-f,#shub-root #sa-panel .sa-bus{height:28px;padding:0 7px;font:400 13px/1.4 var(--ui-font);border-color:var(--ui-border-input);color:var(--ui-fg);}' +
    '#shub-root #sa-panel .sa-btn{height:30px;padding:0 6px;font:400 13px/1 var(--ui-font);border-color:var(--ui-border-input);color:var(--ui-fg);}' +
    '#shub-root #sa-panel .sa-btn:hover{background:var(--ui-border);}' +
    '#shub-root #sa-panel .sa-btn.go{background:var(--ui-primary);border-color:var(--ui-primary);color:#fff !important;}' +
    '#shub-root #sa-panel .sa-btn.go:hover{background:var(--ui-primary-hover);border-color:var(--ui-primary-hover);}' +
    '#shub-root #sa-panel .sa-cuenta,#shub-root #sa-panel .sa-st,#shub-root #sa-panel .sa-plabel{font-size:12px;}' +
    '#shub-root #sa-panel .sa-i{height:28px;line-height:27px;font:400 13px/27px var(--ui-font);}' +
    '#shub-root #sa-panel .sa-grupo{padding:7px 6px 3px;font-size:12px;line-height:1.4;text-transform:none;letter-spacing:0;}' +
    '#shub-root #sa-panel .sa-avisos{font-size:12px;line-height:1.4;}' +
    '#shub-root #sa-prev{font:400 13px/1.4 var(--ui-font);}' +
    '#shub-root #sa-prev-bar strong{font:400 12px/1.3 var(--ui-font);text-transform:none;letter-spacing:0;}' +
    '#shub-root #sa-prev-bar span{font-size:12px;}' +
    '#shub-root #sa-prev-bar button{font:400 12px/22px var(--ui-font);}' +
    /* Ajustes: section labels readable and not shouting. */
    '#shub-root #etcfg-pane h3{font-size:13px;text-transform:none;letter-spacing:0;color:var(--ui-muted);}' +
    '#shub-root #etcfg-pane .etcfg-card-campo{font-size:13px;}' +
    '#shub-root #etcfg-pane .etcfg-tabla .etcfg-boton,#shub-root #etcfg-pane .etcfg-card-pie .etcfg-boton{font-size:13px;}';

  ET.ui.style(CSS);
})();
