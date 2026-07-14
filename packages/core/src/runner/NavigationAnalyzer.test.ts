import { describe, expect, it } from 'vitest';
import { NavigationAnalyzer } from './NavigationAnalyzer.js';
import type { ClickAction, NavigationAction, Recording } from '../types/index.js';

describe('NavigationAnalyzer', () => {
  const analyzer = new NavigationAnalyzer();

  const submitClick = {
    id: 'act_click_submit',
    type: 'click',
    timestamp: 1_000,
    url: 'https://example.com/login',
    tagName: 'button',
    selector: {
      css: 'form button[type="submit"]',
      text: 'Login',
      priority: ['css', 'text'],
    },
    coordinates: { x: 10, y: 10 },
    coordinatesRelativeTo: 'element',
    button: 'left',
    clickCount: 1,
    modifiers: [],
    text: 'Login',
    clickType: 'submit',
    clickIntent: { type: 'form-submit' },
    context: {
      navigationIntent: 'submit-form',
      expectedUrlChange: {
        type: 'same-page',
        patterns: [],
        isSuccessFlow: false,
        beforeUrl: 'https://example.com/login',
      },
    },
  } as ClickAction & { clickIntent: { type: 'form-submit' } };

  const formSubmitNavigation: NavigationAction = {
    id: 'act_nav',
    type: 'navigation',
    timestamp: 1_600,
    url: 'https://example.com/dashboard',
    from: 'https://example.com/login',
    to: 'https://example.com/dashboard',
    navigationTrigger: 'click',
    waitUntil: 'load',
    duration: 0,
  };

  const recording: Recording = {
    id: 'rec_auth_nav',
    testName: 'Auth navigation classification',
    url: 'https://example.com/login',
    startTime: new Date().toISOString(),
    userAgent: 'Mozilla/5.0',
    viewport: { width: 1280, height: 720 },
    actions: [submitClick, formSubmitNavigation],
    version: '1.0.0',
  };

  it('should classify submit-like clicks as form-submit navigation triggers', () => {
    const analysis = analyzer.analyzeNavigation(formSubmitNavigation, submitClick, recording, 1);

    expect(analysis.realTrigger).toBe('form-submit');
    expect(analysis.confidence).toBe('high');
  });

  it('should rewrite mislabeled click navigation to form-submit during preprocessing', () => {
    const { correctedActions, warnings } = analyzer.preprocessRecording(recording);
    const correctedNavigation = correctedActions[1] as NavigationAction & {
      _originalTrigger?: string;
    };

    expect(warnings).toHaveLength(1);
    expect(correctedNavigation.navigationTrigger).toBe('form-submit');
    expect(correctedNavigation._originalTrigger).toBe('click');
  });
});
