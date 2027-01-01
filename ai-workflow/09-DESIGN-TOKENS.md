
### Borderline Design

:root,
[data-theme="dark"] {
  color-scheme: dark;

  --page-bg:        #161616;
  --card-surface:   #1e1e1e;   /* cards and tables */
  --table-divider:  #2c2c2c;
  --surface:        #1a1a1a;   /* slight gradient to #151515 */
  --surface-sunken: #121212;   /* segmented control track */
  --border-outer:   #0b0b0b;
  --border-inner:   #333333;
  --divider:        #2a2a2a;

  --text-primary:   #f5f5f5;
  --text-secondary: #a3a3a3;
  --text-muted:     #8a8a8a;   /* placeholders */

  --up-text:        #4ade80;
  --up-bg:          #12261a;
  --up-border:      #1f4a30;
  --down-text:      #f87171;
  --down-bg:        #2a1414;
  --down-border:    #5a2323;

  --focus-border:   #8a8a8a;
  --error-border:   #f87171;
}

[data-theme="light"] {
  color-scheme: light;

  --page-bg:        #eeeeee;
  --surface:        #f7f7f7;   /* slight gradient to #f2f2f2 */
  --surface-sunken: #e6e6e6;
  --border-outer:   #cfcfcf;
  --border-inner:   #ffffff;
  --divider:        #e0e0e0;

  --text-primary:   #111111;
  --text-secondary: #555555;
  --text-muted:     #6f6f6f;   /* placeholders */

  --up-text:        #166534;
  --up-bg:          #e8f5ec;
  --up-border:      #bfe3cb;
  --down-text:      #b91c1c;
  --down-bg:        #fcebeb;
  --down-border:    #f2c4c4;

  --focus-border:   #111111;
  --error-border:   #b91c1c;
}

/* Shared in both themes */
:root {
  --radius-card:   16px;
  --radius-input:  16px;
  --radius-button: 14px;
  --radius-chip:   8px;
}
