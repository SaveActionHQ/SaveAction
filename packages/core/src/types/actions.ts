import type { SelectorStrategy } from './selectors.js';

/**
 * Selector with metadata for priority-based fallback (Phase 2)
 */
export interface SelectorWithMetadata {
  strategy:
    | 'id'
    | 'aria-label'
    | 'name'
    | 'text-content'
    | 'src-pattern'
    | 'css'
    | 'xpath'
    | 'position'
    | 'css-semantic' // CSS with :has-text() pseudo-selector
    | 'href-pattern'; // Link href pattern matching
  value: any;
  context?: string; // Optional context for scoped searches (e.g., "swal2-actions")
  priority: number; // 1-11 (lower = higher priority)
  confidence: number; // 0-100 (higher = more reliable)
}

/**
 * Content signature for fallback element identification (Phase 2)
 */
export interface ContentSignature {
  elementType: string; // 'div', 'li', 'article', etc.
  listContainer?: string; // CSS selector for parent list
  contentFingerprint: {
    heading?: string;
    subheading?: string;
    imageAlt?: string;
    imageSrc?: string;
    linkHref?: string;
    price?: string;
    rating?: string;
  };
  visualHints?: {
    position?: number;
    nearText?: string;
  };
  fallbackPosition?: number; // Last resort: position in list
}

/**
 * Navigation intent metadata from recorder
 */
export interface NavigationIntentMetadata {
  navigationIntent?:
    | 'checkout-complete'
    | 'submit-form'
    | 'close-modal-and-redirect'
    | 'navigate-to-page'
    | 'logout'
    | 'none';
  expectedUrlChange?: {
    type: 'success' | 'redirect' | 'same-page' | 'error';
    patterns: string[];
    isSuccessFlow: boolean;
    beforeUrl?: string;
    afterUrl?: string;
  };
  isTerminalAction?: boolean;
  actionGroup?: string;
  dependentActions?: string[];
  isInsideModal?: boolean;
  modalId?: string;
}

/**
 * Base interface for all action types
 */
export interface BaseAction {
  id: string; // Unique action ID (act_xxx)
  type: ActionType;
  timestamp: number; // Unix timestamp in milliseconds (action START time)
  completedAt?: number; // Unix timestamp when action completed (action END time)
  url: string; // Current page URL
  frameId?: string; // iFrame identifier if in frame
  frameUrl?: string; // iFrame URL if in frame
  frameSelector?: string; // Selector to target frame
  tabIndex?: number; // Tab index (0 = original tab, 1+ = new tabs)
  context?: NavigationIntentMetadata; // Navigation intent metadata from recorder

  // Phase 2: Optional action flags
  isOptional?: boolean;
  skipIfNotFound?: boolean;
  reason?: string; // Why optional (e.g., "modal-close-button", "hover-preview")

  // Phase 2: Multi-strategy selectors (for new recordings)
  selectors?: SelectorWithMetadata[];

  // Phase 2: Content signature for fallback
  contentSignature?: ContentSignature;
}

/**
 * Click action (left, right, middle, double-click)
 */
export interface ClickAction extends BaseAction {
  type: 'click';
  selector: SelectorStrategy; // Multi-strategy selector object (legacy)
  tagName: string;
  text?: string; // Button/link text content
  coordinates: { x: number; y: number };
  coordinatesRelativeTo: 'element' | 'viewport' | 'document';
  button: 'left' | 'right' | 'middle';
  clickCount: number; // 1 = single, 2 = double
  modifiers: ModifierKey[]; // ['ctrl', 'shift', 'alt', 'meta']

  // Phase 2: Modal context support
  modalContext?: {
    withinModal: boolean;
    modalDetected: boolean;
    modalId?: string;
    requiresModalState?: boolean;
  };

  // Phase 2.5: AJAX form detection support (from recorder)
  expectsNavigation?: boolean; // False for AJAX forms that don't cause page navigation
  isAjaxForm?: boolean; // True for forms that submit via AJAX without redirecting
  clickType?: 'standard' | 'submit' | 'toggle-input' | 'dropdown-trigger'; // Type classification

  // Phase 3: Dropdown autocomplete parent recovery support
  // Set by the recorder when the clicked element is inside a dynamic container
  // (autocomplete suggestion list, dropdown menu, combobox, etc.)
  dropdownMetadata?: DropdownClickMetadata;
}

/**
 * Metadata for click actions targeting elements inside dynamic containers
 * (autocomplete suggestions, dropdown menus, combobox option lists).
 * Enables the runner to detect and recover when the parent container is closed
 * during replay (e.g., the autocomplete dropdown was dismissed by a prior action).
 */
export interface DropdownClickMetadata {
  /** True if this element is inside a dynamically opened container */
  isInDropdown: boolean;
  /** True if the parent container must be reopened before clicking this element */
  requiresParentOpen: boolean;
  /** CSS selector for the dynamic container (autocomplete list, dropdown, etc.) */
  parentSelector?: string;
  /** CSS selector for the trigger element (input/button that opens the container) */
  parentTrigger?: string;
}

/**
 * Input action (text, email, password, etc.)
 */
export interface InputAction extends BaseAction {
  type: 'input';
  selector: SelectorStrategy;
  tagName: string;
  value: string; // Masked if sensitive
  inputType: string; // text, email, password, etc.
  isSensitive: boolean; // True for passwords/cards
  simulationType: 'type' | 'setValue'; // Keystroke vs instant
  typingDelay?: number; // Delay between keystrokes (ms)
  variableName?: string; // Variable name (e.g., "EMAIL", "PASSWORD") for variable resolution
}

/**
 * Select dropdown action
 */
export interface SelectAction extends BaseAction {
  type: 'select';
  selector: SelectorStrategy;
  tagName: 'select';
  selectedValue: string;
  selectedText: string;
  selectedIndex: number;
}

/**
 * Navigation action (page transitions)
 */
export interface NavigationAction extends BaseAction {
  type: 'navigation';
  from: string;
  to: string;
  navigationTrigger: 'click' | 'form-submit' | 'manual' | 'redirect' | 'back' | 'forward';
  waitUntil: 'load' | 'domcontentloaded' | 'networkidle';
  duration: number; // Navigation duration in ms
}

/**
 * Hover action (mouse hover over element)
 */
export interface HoverAction extends BaseAction {
  type: 'hover';
  selector: SelectorStrategy;
  tagName: string;
  text?: string;
  duration: number; // How long user hovered (ms)
  isDropdownParent?: boolean; // True if hovering to open dropdown
}

/**
 * Scroll action (window or element)
 */
export interface ScrollAction extends BaseAction {
  type: 'scroll';
  scrollX: number;
  scrollY: number;
  element: 'window' | SelectorStrategy; // Window or specific element
}

/**
 * Keypress action (Enter, Tab, Escape, etc.)
 */
export interface KeypressAction extends BaseAction {
  type: 'keypress';
  key: string; // 'Enter', 'Escape', 'Tab', etc.
  code: string; // KeyboardEvent.code
  modifiers: ModifierKey[];
}

/**
 * Form submit action
 */
export interface SubmitAction extends BaseAction {
  type: 'submit';
  selector: SelectorStrategy; // Form selector
  tagName: 'form';
  formData?: Record<string, string>; // Sanitized form data
}

/**
 * Checkpoint action for assertions/validation
 * Created manually by user or auto-generated during recording
 */
export interface CheckpointAction extends BaseAction {
  type: 'checkpoint';
  checkType:
    | 'urlMatch'
    | 'urlContains'
    | 'elementVisible'
    | 'elementText'
    | 'containsText'
    | 'elementHasValue'
    | 'pageTitle'
    | 'pageLoad';
  expectedUrl?: string;
  actualUrl?: string;
  selector?: SelectorStrategy;
  expectedValue?: string;
  actualValue?: string;
  passed: boolean;
  auto?: boolean; // True if auto-generated during recording
}

/**
 * Modal lifecycle event (Phase 2)
 */
export interface ModalLifecycleAction extends BaseAction {
  type: 'modal-lifecycle';
  event: 'modal-opened' | 'modal-state-changed' | 'modal-closed';
  modalElement: {
    id: string | null;
    classes: string | null;
    role: string | null;
    zIndex: string | null;
  };
}

/**
 * Browser dialog action (alert, confirm, prompt)
 * Recorded when the page triggers window.alert(), window.confirm(), or window.prompt()
 * and the user interacts with the dialog.
 */
export interface DialogAction extends BaseAction {
  type: 'dialog';
  dialogType: 'alert' | 'confirm' | 'prompt';
  message: string; // The text shown in the dialog
  response: 'accept' | 'dismiss'; // What the user did
  promptValue?: string; // For prompt: what the user typed (only if accepted)
}

/**
 * File metadata captured during recording
 */
export interface FileUploadFileInfo {
  name: string; // Original file name
  size: number; // File size in bytes
  type: string; // MIME type (e.g., 'image/jpeg')
  lastModified: number; // Unix timestamp
}

/**
 * Tab action for multi-tab support
 * Recorded when new tabs open, user switches tabs, or tabs close
 */
export interface TabAction extends BaseAction {
  type: 'tab';
  tabOperation: 'open' | 'switch' | 'close';
  tabIndex: number; // Source tab index (which tab the event originated from)
  newTabIndex?: number; // For 'open'/'switch': the target tab index
  triggerUrl?: string; // URL of the page that triggered the new tab
  triggerType?: 'target_blank' | 'window_open' | 'popup'; // How the tab was opened
}

/**
 * File upload action
 * Recorded when user selects files via <input type="file">
 */
export interface FileUploadAction extends BaseAction {
  type: 'file-upload';
  selector: SelectorStrategy;
  tagName: string;
  files: FileUploadFileInfo[]; // Array of file metadata
  multiple: boolean; // Whether the input accepts multiple files
  inputId?: string; // The input element's ID attribute
}

/**
 * Drag and drop action
 * Recorded when user drags an element to a target (native HTML5 drag or pointer-based)
 */
export interface DragDropAction extends BaseAction {
  type: 'drag-drop';
  sourceSelector: SelectorStrategy; // Element being dragged
  targetSelector: SelectorStrategy; // Drop target element
  sourceCoordinates: { x: number; y: number }; // Viewport-relative start coordinates
  targetCoordinates: { x: number; y: number }; // Viewport-relative end coordinates
  dragType: 'native' | 'pointer'; // Detection method (native HTML5 drag or pointer events)
  sourceTagName: string;
  targetTagName: string;
}

/**
 * Modifier keys (Ctrl, Shift, Alt, Meta/Cmd)
 */
export type ModifierKey = 'ctrl' | 'shift' | 'alt' | 'meta';

/**
 * All possible action types
 */
export type ActionType =
  | 'click'
  | 'input'
  | 'hover'
  | 'select'
  | 'navigation'
  | 'scroll'
  | 'keypress'
  | 'submit'
  | 'checkpoint'
  | 'modal-lifecycle'
  | 'dialog'
  | 'file-upload'
  | 'tab'
  | 'drag-drop';

/**
 * Union type of all actions
 */
export type Action =
  | ClickAction
  | InputAction
  | HoverAction
  | SelectAction
  | NavigationAction
  | ScrollAction
  | KeypressAction
  | SubmitAction
  | CheckpointAction
  | ModalLifecycleAction
  | DialogAction
  | FileUploadAction
  | TabAction
  | DragDropAction;

/**
 * Type guard for ClickAction
 */
export function isClickAction(action: Action): action is ClickAction {
  return action.type === 'click';
}

/**
 * Type guard for InputAction
 */
export function isInputAction(action: Action): action is InputAction {
  return action.type === 'input';
}

/**
 * Type guard for NavigationAction
 */
export function isNavigationAction(action: Action): action is NavigationAction {
  return action.type === 'navigation';
}

/**
 * Type guard for HoverAction
 */
export function isHoverAction(action: Action): action is HoverAction {
  return action.type === 'hover';
}

/**
 * Type guard for ScrollAction
 */
export function isScrollAction(action: Action): action is ScrollAction {
  return action.type === 'scroll';
}

/**
 * Type guard for SelectAction
 */
export function isSelectAction(action: Action): action is SelectAction {
  return action.type === 'select';
}

/**
 * Type guard for ModalLifecycleAction (Phase 2)
 */
export function isModalLifecycleAction(action: Action): action is ModalLifecycleAction {
  return action.type === 'modal-lifecycle';
}

/**
 * Type guard for CheckpointAction
 */
export function isCheckpointAction(action: Action): action is CheckpointAction {
  return action.type === 'checkpoint';
}

/**
 * Type guard for DialogAction (browser dialogs: alert, confirm, prompt)
 */
export function isDialogAction(action: Action): action is DialogAction {
  return action.type === 'dialog';
}

/**
 * Type guard for FileUploadAction
 */
export function isFileUploadAction(action: Action): action is FileUploadAction {
  return action.type === 'file-upload';
}

/**
 * Type guard for TabAction
 */
export function isTabAction(action: Action): action is TabAction {
  return action.type === 'tab';
}

/**
 * Type guard for DragDropAction
 */
export function isDragDropAction(action: Action): action is DragDropAction {
  return action.type === 'drag-drop';
}
