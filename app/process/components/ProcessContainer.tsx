"use client";

import { useEffect, useRef } from "react";
import {
  Person,
  ProcessNode,
  ValueDef,
  formatFactor,
  formatValue,
  getColorTheme,
  getLayout,
  getNodeValue,
  hasFactors,
  isNodeComplete,
  isNodePartial,
  resolveNodeValueDef,
  resolveUnit,
  unitForType,
  factorToDisplay,
} from "@/app/process/lib/process-utils";
import type { EditingField } from "@/app/process/hooks/useProcessEditor";

type CompletionCheckboxProps = {
  checked: boolean;
  indeterminate: boolean;
  locked: boolean;
  onToggle: () => void;
};

export function CompletionCheckbox({
  checked,
  indeterminate,
  locked,
  onToggle,
}: CompletionCheckboxProps) {
  const borderColor = checked ? "#2F9E58" : indeterminate ? "#7FBF93" : "#B8C5D6";

  return (
    <button
      type="button"
      aria-pressed={checked}
      aria-label={
        checked ? "Mark as incomplete" : locked ? "Complete all subprocesses first" : "Mark as complete"
      }
      title={locked && !checked ? "Complete all subprocesses first" : undefined}
      onPointerDown={(event) => event.stopPropagation()}
      onClick={(event) => {
        event.stopPropagation();
        onToggle();
      }}
      style={{
        flexShrink: 0,
        width: "22px",
        height: "22px",
        marginTop: "2px",
        borderRadius: "6px",
        border: `1.5px solid ${borderColor}`,
        background: checked ? "#2F9E58" : "#FFFFFF",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        cursor: locked && !checked ? "not-allowed" : "pointer",
        padding: 0,
        transition: "background 0.15s ease, border-color 0.15s ease",
      }}
    >
      {checked && (
        <svg width="13" height="13" viewBox="0 0 16 16" fill="none" aria-hidden="true">
          <path d="M3 8.5L6.5 12L13 4.5" stroke="white" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      )}
      {!checked && indeterminate && (
        <div style={{ width: "10px", height: "2.5px", borderRadius: "2px", background: "#2F9E58" }} />
      )}
    </button>
  );
}

function countDescendants(node: ProcessNode): number {
  let n = 0;
  (node.children ?? []).forEach((c) => {
    n += 1 + countDescendants(c);
  });
  return n;
}

type CollapseToggleProps = {
  collapsed: boolean;
  hiddenCount: number;
  onToggle: () => void;
};

function CollapseToggle({ collapsed, hiddenCount, onToggle }: CollapseToggleProps) {
  return (
    <button
      type="button"
      aria-expanded={!collapsed}
      aria-label={collapsed ? "Expand subprocesses" : "Collapse subprocesses"}
      title={collapsed ? `Expand (${hiddenCount} hidden)` : "Collapse subprocesses"}
      onPointerDown={(event) => event.stopPropagation()}
      onClick={(event) => {
        event.stopPropagation();
        onToggle();
      }}
      style={{
        flexShrink: 0,
        height: "22px",
        minWidth: "22px",
        marginTop: "2px",
        padding: collapsed ? "0 6px" : 0,
        borderRadius: "6px",
        border: "1.5px solid #B8C5D6",
        background: "#FFFFFF",
        color: "#4B5563",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        gap: "3px",
        fontSize: "10px",
        fontWeight: 600,
        lineHeight: 1,
        cursor: "pointer",
      }}
    >
      <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        {collapsed ? <path d="m9 18 6-6-6-6" /> : <path d="m6 9 6 6 6-6" />}
      </svg>
      {collapsed && <span>+{hiddenCount}</span>}
    </button>
  );
}

type ProcessContainerProps = {
  node: ProcessNode;
  level: number;
  colorIndex: number;
  completed: Set<string>;
  onToggleComplete: (node: ProcessNode) => void;
  onEditNode: (id: string, field: EditingField, currentValue: string) => void;

  /** Document default value type, used for leaves without their own. */
  defaultValueDef: ValueDef;
  /** Per-value-type display units, from the document. */
  displayUnits: Record<string, string>;

  valuesVisible: boolean;
  inValueScope: boolean;
  valueScopeRootId: string | null;
  warnIfMissingValue: boolean;

  registerNodeRef: (id: string, el: HTMLDivElement | null) => void;
  activeNodeId: string | null;
  onSelectNode: (id: string) => void;
  numberPath?: number[];
  persons: Person[];
  onOpenAssignPopup: (nodeId: string) => void;
  matchedNodeIds?: Set<string>;
  activeMatchId?: string | null;

  /** Ids of parents whose subprocesses are hidden. UI-only, not saved. */
  collapsedIds?: Set<string>;
  onToggleCollapse?: (id: string) => void;
};

export function ProcessContainer({
  node,
  level,
  colorIndex,
  completed,
  onToggleComplete,
  onEditNode,
  defaultValueDef,
  displayUnits,
  valuesVisible,
  inValueScope,
  valueScopeRootId,
  warnIfMissingValue,
  registerNodeRef,
  activeNodeId,
  onSelectNode,
  numberPath = [],
  persons,
  onOpenAssignPopup,
  matchedNodeIds,
  activeMatchId,
  collapsedIds,
  onToggleCollapse,
}: ProcessContainerProps) {
  const children = node.children ?? [];
  const layout = getLayout(level);
  const color = getColorTheme(level, colorIndex);

  const isCompleted = isNodeComplete(node, completed);
  const isPartial = isNodePartial(node, completed);
  const isParent = children.length > 0;
  const isSearchMatch = matchedNodeIds?.has(node.id) ?? false;
  const isActiveSearchMatch = activeMatchId === node.id;

  // Root is never collapsible.
  const canCollapse = isParent && level > 0 && !!onToggleCollapse;
  const isCollapsed = canCollapse && (collapsedIds?.has(node.id) ?? false);
  const hiddenCount = isCollapsed ? countDescendants(node) : 0;

  const showValueHere = valuesVisible && inValueScope;

  // Resolve the value def for THIS node. A leaf can override the doc
  // default via node.valueType.
  const valueDef = resolveNodeValueDef(node, defaultValueDef);
  const displayUnit = unitForType(valueDef, displayUnits);

  const valueResult = getNodeValue(node);

  const ownValue: number | undefined = (() => {
    if (typeof node.value === "number") return node.value;
    if (typeof node.area === "number") return node.area;
    return undefined;
  })();

  const childResults = children.map((c) => getNodeValue(c));
  const anyChildHasValue = childResults.some((r) => r.value !== null);

  const numberLabel = level > 0 && numberPath.length > 0 ? numberPath.join(".") : null;

  const assignedNames = (node.assignedPersonIds ?? [])
    .map((pid) => persons.find((p) => p.id === pid)?.name)
    .filter((name): name is string => Boolean(name));

  const defHasFactors = hasFactors(valueDef);

  const longPressTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const longPressTriggered = useRef(false);

  const startLongPress = (field: EditingField, value: string) => {
    longPressTriggered.current = false;
    longPressTimer.current = setTimeout(() => {
      longPressTriggered.current = true;
      onEditNode(node.id, field, value);
    }, 600);
  };

  const cancelLongPress = () => {
    if (longPressTimer.current) {
      clearTimeout(longPressTimer.current);
      longPressTimer.current = null;
    }
  };

  useEffect(() => cancelLongPress, []);

  const handleTextPointerDown = (e: React.PointerEvent, field: EditingField) => {
    if (e.pointerType === "touch" || e.pointerType === "pen") {
      let value = "";
      if (field === "label") {
        value = node.label;
      } else if (field === "description") {
        value = node.description ?? "";
      } else if (field === "value") {
        if (ownValue !== undefined) {
          const disp = ownValue * resolveUnit(valueDef, displayUnit).fromBase;
          value = String(Math.round(disp * 1e6) / 1e6);
        }
      } else if (field === "factor1") {
        value = node.factor1 === undefined ? "" : String(Math.round(factorToDisplay(node.factor1, valueDef, displayUnit) * 1e6) / 1e6);
      } else if (field === "factor2") {
        value = node.factor2 === undefined ? "" : String(Math.round(factorToDisplay(node.factor2, valueDef, displayUnit) * 1e6) / 1e6);
      }
      startLongPress(field, value);
    }
  };

  const handleTextPointerUp = () => cancelLongPress();

  const handleDoubleClick = (field: EditingField, value: string) => {
    if (longPressTriggered.current) {
      longPressTriggered.current = false;
      return;
    }
    onEditNode(node.id, field, value);
  };

  return (
    <div
      ref={(el) => registerNodeRef(node.id, el)}
      data-node-id={node.id}
      className={node.important ? "important-pulse" : undefined}
      onClick={(e) => {
        e.stopPropagation();
        onSelectNode(node.id);
      }}
      style={{
        position: level === 0 ? undefined : "relative",
        zIndex: level === 0 ? undefined : 10,
        background: color.background,
        border: `1.5px solid ${
          activeNodeId === node.id ? "#3b82f6" : isSearchMatch ? "#EAB308" : color.border
        }`,
        outline: isCompleted ? "2px solid #2F9E58" : "none",
        outlineOffset: "2px",
        borderRadius: level === 0 ? "18px" : "14px",
        height: "fit-content",
        minHeight: node.height ? `${node.height}px` : undefined,
        width: level === 0 ? "100%" : node.width ? `${node.width}px` : "100%",
        maxWidth: "100%",
        minWidth: 0,
        boxSizing: "border-box",
        padding: layout.padding,
        overflow: "hidden",
        cursor: "pointer",
        transition: "box-shadow 0.15s ease, border-color 0.15s ease",
        boxShadow: [
          activeNodeId === node.id ? "0 0 0 2px rgba(59,130,246,0.5)" : null,
          node.important ? "0 0 0 2px rgba(217,119,6,0.45)" : null,
          isActiveSearchMatch ? "0 0 0 3px rgba(234,88,12,0.9)" : isSearchMatch ? "0 0 0 2px rgba(234,179,8,0.7)" : null,
        ].filter(Boolean).join(", ") || "none",
      }}
    >
      <div style={{ display: "flex", alignItems: "flex-start", gap: "8px" }}>
        <CompletionCheckbox
          checked={isCompleted}
          indeterminate={isPartial}
          locked={isParent}
          onToggle={() => onToggleComplete(node)}
        />

        <div
          style={{
            flex: 1,
            minWidth: 0,
            color: color.title,
            fontSize: layout.titleSize,
            fontWeight: 600,
            lineHeight: 1.25,
            textAlign: "left",
            whiteSpace: "normal",
            overflowWrap: "break-word",
            wordBreak: "normal",
            hyphens: "auto",
            cursor: "text",
            border: "1px solid transparent",
            WebkitTouchCallout: "none",
            WebkitUserSelect: "none",
            userSelect: "none",
          }}
          onPointerDown={(e) => handleTextPointerDown(e, "label")}
          onPointerUp={handleTextPointerUp}
          onPointerCancel={handleTextPointerUp}
          onPointerLeave={handleTextPointerUp}
          onDoubleClick={() => handleDoubleClick("label", node.label)}
        >
          {numberLabel && (
            <span style={{ opacity: 0.55, fontWeight: 700, marginRight: "6px" }}>{numberLabel}.</span>
          )}
          {node.important && (
            <span title="Important" style={{ color: "#D97706", marginRight: "5px" }}>★</span>
          )}
          {node.label}
        </div>

        {canCollapse && (
          <CollapseToggle
            collapsed={isCollapsed}
            hiddenCount={hiddenCount}
            onToggle={() => onToggleCollapse!(node.id)}
          />
        )}
      </div>

      {node.description && (
        <div
          style={{
            marginTop: "7px",
            marginLeft: "30px",
            color: color.description,
            fontSize: layout.descriptionSize,
            lineHeight: 1.4,
            textAlign: "left",
            whiteSpace: "pre-wrap",
            overflowWrap: "break-word",
            wordBreak: "normal",
            hyphens: "auto",
            minWidth: 0,
            cursor: "text",
            border: "1px solid transparent",
            WebkitTouchCallout: "none",
            WebkitUserSelect: "none",
            userSelect: "none",
          }}
          onPointerDown={(e) => handleTextPointerDown(e, "description")}
          onPointerUp={handleTextPointerUp}
          onPointerCancel={handleTextPointerUp}
          onPointerLeave={handleTextPointerUp}
          onDoubleClick={() => handleDoubleClick("description", node.description ?? "")}
        >
          {node.description}
        </div>
      )}

      {/* VALUE — uses the node's own value type. */}
      {level > 0 && showValueHere && (
        <>
          {!isParent && ownValue !== undefined && (
            <>
              <div
                onPointerDown={(e) => handleTextPointerDown(e, "value")}
                onPointerUp={handleTextPointerUp}
                onPointerCancel={handleTextPointerUp}
                onPointerLeave={handleTextPointerUp}
                onDoubleClick={() => {
                  const disp = ownValue * resolveUnit(valueDef, displayUnit).fromBase;
                  handleDoubleClick("value", String(Math.round(disp * 1e6) / 1e6));
                }}
                style={{
                  marginTop: "5px",
                  marginLeft: "30px",
                  fontSize: "10px",
                  lineHeight: 1.3,
                  fontWeight: 600,
                  color: "#2F6FBF",
                  cursor: "text",
                  userSelect: "none",
                  WebkitTouchCallout: "none",
                  WebkitUserSelect: "none",
                }}
                title={`Double-click to edit ${valueDef.label.toLowerCase()}`}
              >
                {formatValue(ownValue, valueDef, displayUnit)}
                <span style={{ color: "#9CA3AF", fontWeight: 400, marginLeft: "6px" }}>
                  ({valueDef.label})
                </span>
              </div>

              {defHasFactors && (
                <div
                  style={{
                    marginTop: "3px",
                    marginLeft: "30px",
                    fontSize: "10px",
                    lineHeight: 1.35,
                    color: "#6B7280",
                    userSelect: "none",
                    WebkitUserSelect: "none",
                  }}
                >
                  {[
                    { key: "factor1" as const, label: valueDef.factorLabels![0], value: node.factor1 },
                    { key: "factor2" as const, label: valueDef.factorLabels![1], value: node.factor2 },
                  ].map(({ key, label, value }) => (
                    <div
                      key={key}
                      onPointerDown={(e) => handleTextPointerDown(e, key)}
                      onPointerUp={handleTextPointerUp}
                      onPointerCancel={handleTextPointerUp}
                      onPointerLeave={handleTextPointerUp}
                      onDoubleClick={() =>
                        handleDoubleClick(
                          key,
                          value === undefined ? "" : String(Math.round(factorToDisplay(value, valueDef, displayUnit) * 1e6) / 1e6),
                        )
                      }
                      style={{ cursor: "text" }}
                      title={`Double-click to edit ${label.toLowerCase()}`}
                    >
                      {label}:{" "}
                      {value === undefined ? (
                        <span style={{ color: "#B8C5D6", fontStyle: "italic" }}>—</span>
                      ) : (
                        <span style={{ color: "#4B5563", fontWeight: 600 }}>
                          {formatFactor(value, valueDef, displayUnit)}
                        </span>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </>
          )}

          {!isParent && ownValue === undefined && (
            <div
              onClick={(e) => {
                e.stopPropagation();
                onEditNode(node.id, "value", "");
              }}
              onPointerDown={(e) => e.stopPropagation()}
              style={{
                marginTop: "5px",
                marginLeft: "30px",
                fontSize: "10px",
                lineHeight: 1.3,
                fontStyle: "italic",
                color: warnIfMissingValue ? "#B45309" : "#2F6FBF",
                cursor: "pointer",
                userSelect: "none",
              }}
              title={
                warnIfMissingValue
                  ? `Other processes at this level have a ${valueDef.label.toLowerCase()} — click to add one here`
                  : `Click to add a ${valueDef.label.toLowerCase()} to this process`
              }
            >
              {warnIfMissingValue
                ? `⚠ no ${valueDef.label.toLowerCase()} set`
                : `+ add ${valueDef.label.toLowerCase()}`}
            </div>
          )}

          {isParent && valueResult.value !== null && (
            <div
              style={{
                marginTop: "5px",
                marginLeft: "30px",
                fontSize: "10px",
                lineHeight: 1.3,
                fontStyle: "italic",
                color: valueResult.partial ? "#B45309" : "#8B96A5",
                userSelect: "none",
              }}
              title={
                valueResult.partial
                  ? `Sum of subprocesses that have a ${valueDef.label.toLowerCase()} — some here have none`
                  : `Sum of subprocesses' ${valueDef.label.toLowerCase()}`
              }
            >
              Σ {formatValue(valueResult.value, valueDef, displayUnit)}
              {valueResult.partial ? " · partial" : ""}
            </div>
          )}
        </>
      )}

      {level > 0 && (
        <div
          onClick={(e) => {
            e.stopPropagation();
            onOpenAssignPopup(node.id);
          }}
          onPointerDown={(e) => e.stopPropagation()}
          style={{
            marginTop: "5px",
            marginLeft: "30px",
            fontSize: "10px",
            lineHeight: 1.3,
            color: assignedNames.length > 0 ? "#8B96A5" : "#B8C5D6",
            cursor: "pointer",
            userSelect: "none",
            fontStyle: assignedNames.length > 0 ? "normal" : "italic",
          }}
          title="Click to assign or remove people"
        >
          {assignedNames.length > 0 ? assignedNames.join(", ") : "+ assign person"}
        </div>
      )}

      {children.length > 0 && !isCollapsed && (
        <div
          style={{
            marginTop: "16px",
            display: level === 0 ? "grid" : "flex",
            gridTemplateColumns: level === 0 ? `repeat(${children.length}, minmax(0, 1fr))` : undefined,
            flexDirection: level === 0 ? undefined : "column",
            gap: level === 0 ? "40px" : "24px",
            width: "100%",
            maxWidth: "100%",
            minWidth: 0,
            alignItems: "stretch",
            boxSizing: "border-box",
          }}
        >
          {children.map((child, index) => {
            const childIsScopeRoot = child.id === valueScopeRootId;
            const childInScope = inValueScope || childIsScopeRoot;

            return (
              <ProcessContainer
                key={child.id}
                node={child}
                level={level + 1}
                colorIndex={level === 0 ? index : colorIndex}
                completed={completed}
                onToggleComplete={onToggleComplete}
                onEditNode={onEditNode}
                defaultValueDef={defaultValueDef}
                displayUnits={displayUnits}
                valuesVisible={valuesVisible}
                inValueScope={childInScope}
                valueScopeRootId={valueScopeRootId}
                warnIfMissingValue={childInScope && anyChildHasValue && childResults[index].value === null}
                registerNodeRef={registerNodeRef}
                activeNodeId={activeNodeId}
                onSelectNode={onSelectNode}
                numberPath={[...numberPath, index + 1]}
                persons={persons}
                onOpenAssignPopup={onOpenAssignPopup}
                matchedNodeIds={matchedNodeIds}
                activeMatchId={activeMatchId}
                collapsedIds={collapsedIds}
                onToggleCollapse={onToggleCollapse}
              />
            );
          })}
        </div>
      )}
    </div>
  );
}