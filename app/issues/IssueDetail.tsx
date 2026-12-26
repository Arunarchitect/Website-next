// app/issues/IssueDetail.tsx
//
// Full single-issue view. Standalone on the /issues/[id] page.

"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import axios from "axios";
import {
  getPriorityColor,
  getOrganisationMembers,
  getAssignableUsers,
  getProjectDrawings,
  getMyOrganisations,
  getOrganisationProjects,
  getDeliverablesForProject,
  AssigneeOption,
  DrawingOption,
  OrganisationSummary,
  ProjectSummary,
  DeliverableOption,
} from "./issueApi";
import {
  Issue,
  IssueComment,
  BimIssue,
  isBimIssue,
  IssueStatus,
  IssuePriority,
} from "./issueTypes";

import { ExpandableText } from "./ExpandableText";

import { ManageAccessPanel } from "./IssueCardAccessParts";
import { AccountabilitySection } from "./AccountabilityParts";
import { renderCommentContent } from "./commentTextRenderer";
import {
  getImageSource,
  useScreenshotUpload,
  DEFAULT_CAMERA_POSITION,
  DEFAULT_CAMERA_DIRECTION,
  DEFAULT_CAMERA_UP_VECTOR,
  DEFAULT_FIELD_OF_VIEW,
  NonBimIssue,
  IssuePatch,
  CurrentUser,
  STATUS_OPTIONS,
  PRIORITY_OPTIONS,
} from "./issueCardHelpers";
import {
  IssueHeader,
  IssueMeta,
  IssueEditForm,
  IssueScopeEditFields,
  ScreenshotSection,
  ScreenshotHistory,
  LinkedDrawingsView,
  LinkedDrawingsEdit,
  CommentsList,
  ResolvePanel,
  ActionsBar,
  AddCommentPanel,
  IssueSidebar,
  ScreenshotModal,
} from "./IssueCardParts";

interface IssueDetailProps {
  issue: Issue;
  commentSortOrder: "asc" | "desc";
  onSortChange: () => void;
  onSave: (patch: Partial<Issue>) => Promise<void>;
  onResolve: (resolution: string, snapshotData?: string, snapshotFormat?: "png" | "jpg") => Promise<void>;
  onAssign: (userId: number, note: string) => Promise<void>;
  onRemoveSnapshot: () => Promise<void>;
  onRemoveAttachment: (index: number) => Promise<void>;
  onAddComment: (text: string, snapshotData?: string, snapshotFormat?: "png" | "jpg") => Promise<void>;
  onDeleteComment: (commentId: string) => Promise<void>;
  onEditComment: (commentId: string, text: string, snapshotData?: string, snapshotFormat?: "png" | "jpg", removeSnapshot?: boolean) => Promise<void>;
  onDeleteIssue: (issueId: string) => Promise<void>;
  onOpenDrawing: (documentId: number) => void;
  currentUser: CurrentUser;
  isUserCreator: (reportedBy: string, user: CurrentUser) => boolean;
  onUpdateAccess: (access: {
    classification: Issue["classification"];
    allowedRoles: string[];
    sharedWith: number[];
  }) => Promise<void>;
}

export function IssueDetail({
  issue,
  commentSortOrder,
  onSortChange,
  onSave,
  onResolve,
  onAssign,
  onRemoveSnapshot,
  onRemoveAttachment,
  onAddComment,
  onDeleteComment,
  onEditComment,
  onDeleteIssue,
  onOpenDrawing,
  currentUser,
  isUserCreator,
  onUpdateAccess,
}: IssueDetailProps) {
  const [isEditing, setIsEditing] = useState(false);
  const [isResolving, setIsResolving] = useState(false);
  const [resolutionText, setResolutionText] = useState("");
  const [selectedScreenshot, setSelectedScreenshot] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [showManageAccess, setShowManageAccess] = useState(false);
  const [accessOrgMembers, setAccessOrgMembers] = useState<AssigneeOption[]>([]);
  const [loadingAccessMembers, setLoadingAccessMembers] = useState(false);
  const shareUrl =
    typeof window !== "undefined"
      ? `${window.location.origin}/issues/${issue.id}`
      : "";

  // ---------------------------------------------------------------------
  // In-flight submission guards.
  // ---------------------------------------------------------------------
  const isSavingEditRef = useRef(false);
  const [isSavingEdit, setIsSavingEdit] = useState(false);

  const isSavingResolveRef = useRef(false);
  const [isSavingResolve, setIsSavingResolve] = useState(false);

  const isReopeningRef = useRef(false);
  const [isReopening, setIsReopening] = useState(false);

  const isSavingCommentRef = useRef(false);
  const [isSavingComment, setIsSavingComment] = useState(false);

  const isSavingCommentEditRef = useRef(false);
  const [isSavingCommentEdit, setIsSavingCommentEdit] = useState(false);

  const mainScreenshot = useScreenshotUpload(undefined, false);
  const resolutionScreenshot = useScreenshotUpload(undefined, true);
  const commentScreenshot = useScreenshotUpload(undefined, true);
  const editingCommentScreenshotUpload = useScreenshotUpload(undefined, true);

  const [showCommentInput, setShowCommentInput] = useState(false);
  const [commentText, setCommentText] = useState("");

  const [showHistory, setShowHistory] = useState(false);
  const [showAllComments, setShowAllComments] = useState(false);

  const [editingCommentId, setEditingCommentId] = useState<string | null>(null);
  const [editingCommentText, setEditingCommentText] = useState("");
  const [editingCommentHasExistingImage, setEditingCommentHasExistingImage] = useState(false);

  const [form, setForm] = useState({
    title: issue.title,
    description: issue.description,
    status: issue.status,
    priority: issue.priority,
    assignedTo: issue.assignedTo ?? "",
    assignedToId: issue.assignedToId ?? null,
    dueDate: issue.dueDate ?? "",
  });

  useEffect(() => {
    if (!isEditing) {
      setForm({
        title: issue.title,
        description: issue.description,
        status: issue.status,
        priority: issue.priority,
        assignedTo: issue.assignedTo ?? "",
        assignedToId: issue.assignedToId ?? null,
        dueDate: issue.dueDate ?? "",
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [issue.id, issue.title, issue.description, issue.status, issue.priority, issue.assignedTo, issue.assignedToId, issue.dueDate]);

  const [assigneeOptions, setAssigneeOptions] = useState<AssigneeOption[]>([]);
  const [loadingAssignees, setLoadingAssignees] = useState(false);

  const [drawingOptions, setDrawingOptions] = useState<DrawingOption[]>([]);
  const [loadingDrawings, setLoadingDrawings] = useState(false);
  const [linkedDocIds, setLinkedDocIds] = useState<number[]>(
    (issue.linkedDocuments || []).map((d) => d.id)
  );
  const [drawingToAdd, setDrawingToAdd] = useState<number | "">("");

  const [editOrgId, setEditOrgId] = useState<number | "">("");
  const [editProjectId, setEditProjectId] = useState<number | "">("");
  const [editDeliverableId, setEditDeliverableId] = useState<number | "">("");

  const [editOrganisations, setEditOrganisations] = useState<OrganisationSummary[]>([]);
  const [editProjects, setEditProjects] = useState<ProjectSummary[]>([]);
  const [editDeliverables, setEditDeliverables] = useState<DeliverableOption[]>([]);

  const [loadingEditOrgs, setLoadingEditOrgs] = useState(false);
  const [loadingEditProjects, setLoadingEditProjects] = useState(false);
  const [loadingEditDeliverables, setLoadingEditDeliverables] = useState(false);

  // --- Inline status/priority state (independent of the full edit form) ---
  const [inlineStatus, setInlineStatus] = useState<IssueStatus>(issue.status);
  const [inlinePriority, setInlinePriority] = useState<IssuePriority>(issue.priority);

  useEffect(() => {
    if (!isEditing) {
      setInlineStatus(issue.status);
      setInlinePriority(issue.priority);
    }
  }, [isEditing, issue.status, issue.priority]);

  const issueProjectId = issue.project_id ?? issue.project;
  const issueOrganisationId = issue.organisationId;

  const effectiveOrgId = editOrgId || issueOrganisationId;
  const effectiveProjectId = editProjectId || issueProjectId;

  useEffect(() => {
    if (!isEditing || !effectiveProjectId) return;
    let cancelled = false;
    setLoadingAssignees(true);
    // Moving the issue to another project changes who can be accountable.
    getAssignableUsers(
      effectiveProjectId === issueProjectId ? { issue: issue.id } : { project: effectiveProjectId }
    )
      .then((opts) => { if (!cancelled) setAssigneeOptions(opts); })
      .finally(() => { if (!cancelled) setLoadingAssignees(false); });
    return () => { cancelled = true; };
  }, [isEditing, effectiveProjectId, issueProjectId, issue.id]);

  useEffect(() => {
    if (!showManageAccess || !issueOrganisationId) return;
    let cancelled = false;
    setLoadingAccessMembers(true);
    getOrganisationMembers(issueOrganisationId)
      .then((opts) => { if (!cancelled) setAccessOrgMembers(opts); })
      .finally(() => { if (!cancelled) setLoadingAccessMembers(false); });
    return () => { cancelled = true; };
  }, [showManageAccess, issueOrganisationId]);

  useEffect(() => {
    if (!isEditing || !effectiveProjectId) {
      setDrawingOptions([]);
      return;
    }
    let cancelled = false;
    setLoadingDrawings(true);
    getProjectDrawings(effectiveProjectId)
      .then((opts) => { if (!cancelled) setDrawingOptions(opts); })
      .finally(() => { if (!cancelled) setLoadingDrawings(false); });
    return () => { cancelled = true; };
  }, [isEditing, effectiveProjectId]);

  useEffect(() => {
    if (isEditing) {
      setLinkedDocIds((issue.linkedDocuments || []).map((d) => d.id));
    }
  }, [isEditing, issue.linkedDocuments]);

  useEffect(() => {
    if (!isEditing) return;
    let cancelled = false;

    const initScope = async () => {
      setLoadingEditOrgs(true);
      try {
        const orgs = await getMyOrganisations();
        if (!cancelled) setEditOrganisations(orgs);
      } finally {
        if (!cancelled) setLoadingEditOrgs(false);
      }

      const orgId = issueOrganisationId ?? "";
      if (!cancelled) setEditOrgId(orgId);

      if (orgId) {
        setLoadingEditProjects(true);
        try {
          const projects = await getOrganisationProjects(orgId);
          if (!cancelled) setEditProjects(projects);
        } finally {
          if (!cancelled) setLoadingEditProjects(false);
        }
      } else if (!cancelled) {
        setEditProjects([]);
      }

      const projectId = issueProjectId ?? "";
      if (!cancelled) setEditProjectId(projectId as number | "");

      if (projectId) {
        setLoadingEditDeliverables(true);
        try {
          const deliverables = await getDeliverablesForProject(projectId);
          if (!cancelled) setEditDeliverables(deliverables);
        } finally {
          if (!cancelled) setLoadingEditDeliverables(false);
        }
      } else if (!cancelled) {
        setEditDeliverables([]);
      }

      if (!cancelled) setEditDeliverableId(issue.deliverable ?? "");
    };

    initScope();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isEditing, issue.id]);

  const handleEditOrgChange = async (newOrgId: number | "") => {
    setEditOrgId(newOrgId);
    setEditProjectId("");
    setEditDeliverableId("");
    setEditDeliverables([]);
    if (!newOrgId) {
      setEditProjects([]);
      return;
    }
    setLoadingEditProjects(true);
    try {
      const projects = await getOrganisationProjects(newOrgId);
      setEditProjects(projects);
    } finally {
      setLoadingEditProjects(false);
    }
  };

  const handleEditProjectChange = async (newProjectId: number | "") => {
    setEditProjectId(newProjectId);
    setEditDeliverableId("");
    if (!newProjectId) {
      setEditDeliverables([]);
      return;
    }
    setLoadingEditDeliverables(true);
    try {
      const deliverables = await getDeliverablesForProject(newProjectId);
      setEditDeliverables(deliverables);
    } finally {
      setLoadingEditDeliverables(false);
    }
  };

  const isCreator = isUserCreator(issue.reportedBy, currentUser) ||
    (!!issue.reportedById && !!currentUser.id && issue.reportedById === currentUser.id);

  // Resolve/reopen: reporter, accountable person or org admin (server flag).
  const isFinished = issue.status === "Resolved" || issue.status === "Closed";
  const canResolve = !!issue.canResolve && !isFinished;
  const canReopen = !!issue.canResolve && isFinished;
  const isBim = isBimIssue(issue);

  // Server-computed permission flags (see issueTypes.ts). Fall back to
  // reporter-based `isCreator` for older payloads that predate the flags
  // being exposed, so a plain reporter still sees Edit as before.
  const canEditIssue = issue.canEdit || isCreator;
  const canChangeStatus = issue.canChangeStatus || canEditIssue;
  const canChangePriority = issue.canChangePriority || canEditIssue;

  const ifcElementCount = isBimIssue(issue) ? (issue.ifcElements?.length ?? 0) : 0;

  const isCommentAuthor = useCallback((commentAuthor: string): boolean => {
    if (!commentAuthor || commentAuthor === 'Unknown') return false;
    const ca = commentAuthor.toLowerCase().trim().replace(/\s+/g, '');
    const candidates = [
      currentUser.email.toLowerCase().trim(),
      currentUser.fullName.toLowerCase().trim().replace(/\s+/g, ''),
      currentUser.username.toLowerCase().trim(),
      currentUser.displayName.toLowerCase().trim().replace(/\s+/g, ''),
      ((currentUser.firstName || '') + (currentUser.lastName || '')).toLowerCase().trim(),
    ].filter(Boolean);
    return candidates.includes(ca);
  }, [currentUser]);

  const getCurrentScreenshot = (): string | null => {
    if (isBim) {
      if (!isBimIssue(issue) || !issue.viewpoint?.snapshot) return null;
      return getImageSource(issue.viewpoint.snapshot.data);
    }
    const attachments = (issue as NonBimIssue).attachments;
    if (attachments && attachments.length > 0) {
      return getImageSource(attachments[0]);
    }
    return null;
  };

  const currentScreenshot = getCurrentScreenshot();
  const displayScreenshot = mainScreenshot.screenshot
    ? `data:image/${mainScreenshot.format};base64,${mainScreenshot.screenshot}`
    : currentScreenshot;
  const hasScreenshot = !!displayScreenshot && displayScreenshot.length > 0;

  const commentSnapshots = issue.comments.filter((c) => !!c.snapshot);

  const sortedComments = [...issue.comments].sort((a, b) => {
    const dateA = new Date(a.timestamp).getTime();
    const dateB = new Date(b.timestamp).getTime();
    return commentSortOrder === "desc" ? dateB - dateA : dateA - dateB;
  });

  const handleAddComment = async () => {
    if (!commentText.trim()) return;
    if (isSavingCommentRef.current) return;
    isSavingCommentRef.current = true;
    setIsSavingComment(true);
    try {
      setSaveError(null);
      await onAddComment(
        commentText.trim(),
        commentScreenshot.screenshot || undefined,
        commentScreenshot.screenshot ? commentScreenshot.format : undefined
      );
      setCommentText("");
      commentScreenshot.reset();
      setShowCommentInput(false);
    } catch {
      setSaveError('Failed to add comment.');
    } finally {
      isSavingCommentRef.current = false;
      setIsSavingComment(false);
    }
  };

  const handleEditComment = async (commentId: string, originalHadSnapshot: boolean) => {
    if (!editingCommentText.trim()) return;
    if (isSavingCommentEditRef.current) return;
    isSavingCommentEditRef.current = true;
    setIsSavingCommentEdit(true);
    try {
      setSaveError(null);
      const removeSnapshot = originalHadSnapshot && !editingCommentHasExistingImage && !editingCommentScreenshotUpload.screenshot;
      await onEditComment(
        commentId,
        editingCommentText.trim(),
        editingCommentScreenshotUpload.screenshot || undefined,
        editingCommentScreenshotUpload.screenshot ? editingCommentScreenshotUpload.format : undefined,
        removeSnapshot
      );
      setEditingCommentId(null);
      setEditingCommentText("");
      editingCommentScreenshotUpload.reset();
      setEditingCommentHasExistingImage(false);
    } catch (err: unknown) {
      console.error('Edit comment error:', err);
      if (axios.isAxiosError(err) && err.response?.data) {
        const data = err.response.data as Record<string, unknown>;
        const detail = (data.error ?? data.detail) as string | undefined;
        setSaveError(detail || 'Failed to edit comment.');
      } else {
        setSaveError('Failed to edit comment.');
      }
    } finally {
      isSavingCommentEditRef.current = false;
      setIsSavingCommentEdit(false);
    }
  };

  const handleDeleteComment = async (commentId: string) => {
    if (!confirm('Are you sure you want to delete this comment? This cannot be undone.')) return;
    try {
      setSaveError(null);
      await onDeleteComment(commentId);
    } catch (err: unknown) {
      console.error('Delete comment error:', err);
      if (axios.isAxiosError(err) && err.response?.data) {
        const data = err.response.data as Record<string, unknown>;
        const detail = (data.error ?? data.detail) as string | undefined;
        setSaveError(detail || 'Failed to delete comment.');
      } else {
        setSaveError('Failed to delete comment.');
      }
    }
  };

  const handleSave = async () => {
    if (isSavingEditRef.current) return;
    isSavingEditRef.current = true;
    setIsSavingEdit(true);
    try {
      setSaveError(null);

      if (!editProjectId) {
        setSaveError('Please select a project.');
        return;
      }

      const patch: IssuePatch = {
        title: form.title,
        description: form.description,
        status: form.status,
        priority: form.priority,
        dueDate: form.dueDate || undefined,
        project_id: Number(editProjectId),
        deliverable: editDeliverableId ? Number(editDeliverableId) : null,
      };

      // Only when actually changed, so saving an old form can't undo a
      // transfer somebody else made in the meantime.
      if (form.assignedToId && form.assignedToId !== issue.assignedToId) {
        patch.assignedToId = form.assignedToId;
      }

      if (mainScreenshot.screenshot) {
        if (isBim) {
          const bimIssue = issue as BimIssue;
          patch.domain = 'bim';
          patch.viewpoint = {
            camera_position: bimIssue.viewpoint?.cameraPosition || DEFAULT_CAMERA_POSITION,
            camera_direction: bimIssue.viewpoint?.cameraDirection || DEFAULT_CAMERA_DIRECTION,
            camera_up_vector: bimIssue.viewpoint?.cameraUpVector || DEFAULT_CAMERA_UP_VECTOR,
            field_of_view: bimIssue.viewpoint?.fieldOfView || DEFAULT_FIELD_OF_VIEW,
            clipping_planes: bimIssue.viewpoint?.clippingPlanes || [],
            snapshot_data: mainScreenshot.screenshot,
            snapshot_format: mainScreenshot.format,
          };
        } else {
          patch.domain = 'other';
          patch.newAttachmentData = mainScreenshot.screenshot;
          patch.newAttachmentFormat = mainScreenshot.format;
        }
      }

      patch.linkedDocumentIds = linkedDocIds;

      await onSave(patch as Partial<Issue>);
      setIsEditing(false);
      mainScreenshot.setScreenshot(null);
    } catch (err: unknown) {
      console.error('Save error:', err);
      if (axios.isAxiosError(err) && err.response?.status === 403) {
        const data = err.response?.data as Record<string, unknown> | undefined;
        const detail = (data?.error ?? data?.detail) as string | undefined;
        setSaveError(detail || "You don't have permission to edit this issue.");
      } else if (axios.isAxiosError(err) && err.response?.data) {
        const errors = Object.values(err.response.data as Record<string, unknown>).flat().join('\n');
        setSaveError(`Validation Error: ${errors}`);
      } else {
        setSaveError('Failed to save changes. Please try again.');
      }
    } finally {
      isSavingEditRef.current = false;
      setIsSavingEdit(false);
    }
  };

  const handleSaveAccess = async (access: {
    classification: Issue["classification"];
    allowedRoles: string[];
    sharedWith: number[];
  }) => {
    await onUpdateAccess(access);
    setShowManageAccess(false);
  };

  const handleResolveConfirm = async () => {
    if (!resolutionText.trim()) return;
    if (isSavingResolveRef.current) return;
    isSavingResolveRef.current = true;
    setIsSavingResolve(true);
    try {
      setSaveError(null);
      await onResolve(
        resolutionText.trim(),
        resolutionScreenshot.screenshot || undefined,
        resolutionScreenshot.screenshot ? resolutionScreenshot.format : undefined
      );
      setResolutionText("");
      resolutionScreenshot.reset();
      setIsResolving(false);
    } catch (err: unknown) {
      console.error('Resolve error:', err);
      setSaveError('Failed to resolve issue. Please try again.');
    } finally {
      isSavingResolveRef.current = false;
      setIsSavingResolve(false);
    }
  };

  const handleReopen = async () => {
    if (isReopeningRef.current) return;
    isReopeningRef.current = true;
    setIsReopening(true);
    try {
      setSaveError(null);
      await onSave({ status: "Open" } as Partial<Issue>);
    } catch (err: unknown) {
      console.error('Reopen error:', err);
      if (axios.isAxiosError(err) && err.response?.status === 403) {
        setSaveError("You don't have permission to reopen this issue.");
      } else {
        setSaveError('Failed to reopen issue. Please try again.');
      }
    } finally {
      isReopeningRef.current = false;
      setIsReopening(false);
    }
  };

  // ---------------------------------------------------------------------
  // Inline status/priority save — independent of the full edit form.
  // Only sends fields whose value actually changed, so a viewer who can
  // only change `status` never accidentally sends `priority` along.
  // ---------------------------------------------------------------------
  const handleInlineSave = async () => {
    if (isSavingEditRef.current) return;

    const patch: Partial<Issue> = {};
    if (canChangeStatus && inlineStatus !== issue.status) {
      patch.status = inlineStatus;
    }
    if (canChangePriority && inlinePriority !== issue.priority) {
      patch.priority = inlinePriority;
    }

    if (Object.keys(patch).length === 0) return;

    isSavingEditRef.current = true;
    setIsSavingEdit(true);
    try {
      setSaveError(null);
      await onSave(patch);
    } catch (err: unknown) {
      console.error('Inline save error:', err);
      if (axios.isAxiosError(err) && err.response?.status === 403) {
        const data = err.response.data as Record<string, unknown> | undefined;
        const detail = (data?.error ?? data?.detail) as string | undefined;
        setSaveError(detail || "You don't have permission to change that field.");
      } else {
        setSaveError('Failed to save. Please try again.');
      }
    } finally {
      isSavingEditRef.current = false;
      setIsSavingEdit(false);
    }
  };

  const handleImageClick = (src: string) => {
    setSelectedScreenshot(src);
  };

  const handleRemoveSavedScreenshot = async () => {
    if (!window.confirm('Are you sure you want to delete this screenshot? This cannot be undone.')) {
      return;
    }
    try {
      setSaveError(null);
      if (isBim) {
        await onRemoveSnapshot();
      } else {
        await onRemoveAttachment(0);
      }
    } catch {
      setSaveError('Failed to remove screenshot. Please try again.');
    }
  };

  const handleDeleteIssueClick = async () => {
    if (!confirm('Are you sure you want to delete this issue? This cannot be undone.')) {
      return;
    }
    try {
      setSaveError(null);
      await onDeleteIssue(String(issue.id));
    } catch (err: unknown) {
      setSaveError(err instanceof Error ? err.message : 'Failed to delete issue.');
    }
  };

  const handleImageError = (e: React.SyntheticEvent<HTMLImageElement, Event>) => {
    const img = e.currentTarget;
    if (!img.src.includes('test.jpg')) {
      img.src = '/images/test.jpg';
    }
  };

  const startEditComment = (comment: IssueComment) => {
    setEditingCommentId(comment.id);
    setEditingCommentText(comment.text);
    setEditingCommentHasExistingImage(!!comment.snapshot);
    editingCommentScreenshotUpload.reset();
  };

  const removeCommentImage = () => {
    setEditingCommentHasExistingImage(false);
    editingCommentScreenshotUpload.reset();
  };

  const handleUnlinkDrawing = async (documentId: number) => {
    if (!window.confirm('Are you sure you want to unlink this drawing from the issue?')) return;
    try {
      setSaveError(null);
      const remainingIds = (issue.linkedDocuments || [])
        .map((d) => d.id)
        .filter((id) => id !== documentId);
      await onSave({ linkedDocumentIds: remainingIds } as Partial<Issue>);
    } catch {
      setSaveError('Failed to unlink drawing. Please try again.');
    }
  };

  return (
    <div className="issue-card">
      <div className="issue-left">
        <div className="priority-strip" style={{ background: getPriorityColor(issue.priority) }} />

        <div className="issue-content">
          <div className="issue-expanded-header">
            <IssueHeader
              issue={issue}
              isEditing={isEditing}
              titleValue={form.title}
              onTitleChange={(value) => setForm((f) => ({ ...f, title: value }))}
              isBim={isBim}
              isCreator={isCreator}
            />
          </div>

          {saveError && (
            <div className="error-banner small">
              <i className="ti ti-alert-circle" />
              <span>{saveError}</span>
              <button onClick={() => setSaveError(null)}>✕</button>
            </div>
          )}

          {isEditing ? (
            <textarea
              className="field-input description-input"
              value={form.description}
              onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
              onPaste={mainScreenshot.handlePaste}
              rows={3}
            />
          ) : (
            <ExpandableText
              text={issue.description}
              linkify={renderCommentContent}
              className="issue-description"
              wordLimit={30}
            />
          )}

          <ScreenshotSection
            isEditing={isEditing}
            isCreator={isCreator}
            hasScreenshot={hasScreenshot}
            displayScreenshot={displayScreenshot}
            newScreenshot={mainScreenshot.screenshot}
            newScreenshotFormat={mainScreenshot.format}
            processingScreenshot={mainScreenshot.processing}
            isDragging={mainScreenshot.isDragging}
            screenshotError={mainScreenshot.error}
            fileInputRef={mainScreenshot.fileInputRef}
            onFileUpload={mainScreenshot.handleFileUpload}
            onPaste={mainScreenshot.handlePaste}
            onDrop={mainScreenshot.handleDrop}
            onDragOver={mainScreenshot.handleDragOver}
            onDragLeave={mainScreenshot.handleDragLeave}
            onDiscardNew={() => mainScreenshot.setScreenshot(null)}
            onRemoveSavedScreenshot={handleRemoveSavedScreenshot}
            onImageClick={handleImageClick}
            onImageError={handleImageError}
            getImageSource={getImageSource}
          />

          <ScreenshotHistory
            commentSnapshots={commentSnapshots}
            showHistory={showHistory}
            onToggleHistory={() => setShowHistory((v) => !v)}
            onImageClick={handleImageClick}
            onImageError={handleImageError}
            getImageSource={getImageSource}
          />

          <IssueMeta
            issue={issue}
            isEditing={isEditing}
            isBim={isBim}
            ifcElementCount={ifcElementCount}
          />

          {!isEditing && (
            <AccountabilitySection issue={issue} currentUserId={currentUser.id} onAssign={onAssign} />
          )}

          {isEditing && (
            <IssueScopeEditFields
              organisationId={editOrgId}
              projectId={editProjectId}
              deliverableId={editDeliverableId}
              organisations={editOrganisations}
              projects={editProjects}
              deliverables={editDeliverables}
              loadingOrganisations={loadingEditOrgs}
              loadingProjects={loadingEditProjects}
              loadingDeliverables={loadingEditDeliverables}
              onOrganisationChange={handleEditOrgChange}
              onProjectChange={handleEditProjectChange}
              onDeliverableChange={setEditDeliverableId}
            />
          )}

          {isEditing && (
            <IssueEditForm
              form={form}
              setForm={setForm}
              assigneeOptions={assigneeOptions}
              loadingAssignees={loadingAssignees}
              issueOrganisationId={effectiveOrgId}
              fallbackAssignedToLabel={issue.assignedTo ?? undefined}
            />
          )}

          {/* Inline status / priority editor — shown in view mode whenever
              the viewer can change status and/or priority without being a
              full editor. A reporter (or admin) who can fully edit still
              gets the full Edit form via the ActionsBar Edit button; this
              is for everyone else. */}
          {!isEditing && (canChangeStatus || canChangePriority) && !canEditIssue && (
            <div
              className="inline-status-priority"
              style={{ display: 'flex', gap: 10, marginTop: 12, alignItems: 'flex-end', flexWrap: 'wrap' }}
            >
              {canChangeStatus && (
                <div className="form-field" style={{ minWidth: 140 }}>
                  <label>Status</label>
                  <select
                    className="field-select"
                    value={inlineStatus}
                    onChange={(e) => setInlineStatus(e.target.value as IssueStatus)}
                    disabled={isSavingEdit}
                  >
                    {STATUS_OPTIONS.filter((s) => s !== "Resolved").map((s) => (
                      <option key={s} value={s}>{s}</option>
                    ))}
                  </select>
                </div>
              )}
              {canChangePriority && (
                <div className="form-field" style={{ minWidth: 140 }}>
                  <label>Priority</label>
                  <select
                    className="field-select"
                    value={inlinePriority}
                    onChange={(e) => setInlinePriority(e.target.value as IssuePriority)}
                    disabled={isSavingEdit}
                  >
                    {PRIORITY_OPTIONS.map((p) => (
                      <option key={p} value={p}>{p}</option>
                    ))}
                  </select>
                </div>
              )}
              <button
                type="button"
                className="btn-primary small"
                onClick={handleInlineSave}
                disabled={
                  isSavingEdit ||
                  (inlineStatus === issue.status &&
                    (!canChangePriority || inlinePriority === issue.priority))
                }
              >
                <i className={`ti ${isSavingEdit ? 'ti-loader' : 'ti-device-floppy'}`} />
                {isSavingEdit ? 'Saving…' : 'Save'}
              </button>
            </div>
          )}

          {!isEditing && (
            <LinkedDrawingsView
              linkedDocuments={issue.linkedDocuments}
              onOpenDrawing={onOpenDrawing}
              isCreator={isCreator}
              onUnlinkDrawing={handleUnlinkDrawing}
            />
          )}

          {isEditing && (
            <LinkedDrawingsEdit
              linkedDocIds={linkedDocIds}
              setLinkedDocIds={setLinkedDocIds}
              existingLinkedDocuments={issue.linkedDocuments}
              drawingOptions={drawingOptions}
              loadingDrawings={loadingDrawings}
              drawingToAdd={drawingToAdd}
              setDrawingToAdd={setDrawingToAdd}
              issueProjectId={effectiveProjectId}
            />
          )}

          {!isEditing && (
            <CommentsList
              organisationId={issueOrganisationId ?? ''}
              totalCommentCount={issue.comments.length}
              commentSortOrder={commentSortOrder}
              onSortChange={onSortChange}
              showAllComments={showAllComments}
              setShowAllComments={setShowAllComments}
              sortedComments={sortedComments}
              isCommentAuthor={isCommentAuthor}
              onStartEditComment={startEditComment}
              onDeleteComment={handleDeleteComment}
              onImageClick={handleImageClick}
              onImageError={handleImageError}
              getImageSource={getImageSource}
              editingCommentId={editingCommentId}
              editingCommentText={editingCommentText}
              setEditingCommentText={setEditingCommentText}
              editingCommentHasExistingImage={editingCommentHasExistingImage}
              editingCommentScreenshot={editingCommentScreenshotUpload.screenshot}
              editingCommentPreview={editingCommentScreenshotUpload.preview}
              processingEditCommentScreenshot={editingCommentScreenshotUpload.processing}
              editingCommentIsDragging={editingCommentScreenshotUpload.isDragging}
              editingCommentError={editingCommentScreenshotUpload.error}
              editCommentFileInputRef={editingCommentScreenshotUpload.fileInputRef}
              onEditCommentFileUpload={editingCommentScreenshotUpload.handleFileUpload}
              onEditCommentPaste={editingCommentScreenshotUpload.handlePaste}
              onEditCommentDrop={editingCommentScreenshotUpload.handleDrop}
              onEditCommentDragOver={editingCommentScreenshotUpload.handleDragOver}
              onEditCommentDragLeave={editingCommentScreenshotUpload.handleDragLeave}
              onRemoveCommentImage={removeCommentImage}
              onDiscardNewCommentImage={() => editingCommentScreenshotUpload.reset()}
              onCancelEditComment={() => {
                setEditingCommentId(null);
                setEditingCommentText("");
                editingCommentScreenshotUpload.reset();
                setEditingCommentHasExistingImage(false);
              }}
              onSaveEditComment={handleEditComment}
              savingCommentEdit={isSavingCommentEdit}
            />
          )}

          {isResolving && (
            <ResolvePanel
              organisationId={issueOrganisationId ?? ''}
              resolutionText={resolutionText}
              setResolutionText={setResolutionText}
              resolutionPreview={resolutionScreenshot.preview}
              onRemoveResolutionScreenshot={() => resolutionScreenshot.reset()}
              resolveFileInputRef={resolutionScreenshot.fileInputRef}
              onResolutionFileUpload={resolutionScreenshot.handleFileUpload}
              onResolutionPaste={resolutionScreenshot.handlePaste}
              onResolutionDrop={resolutionScreenshot.handleDrop}
              onResolutionDragOver={resolutionScreenshot.handleDragOver}
              onResolutionDragLeave={resolutionScreenshot.handleDragLeave}
              resolutionIsDragging={resolutionScreenshot.isDragging}
              processingResolutionScreenshot={resolutionScreenshot.processing}
              resolutionError={resolutionScreenshot.error}
              onCancelResolve={() => {
                setIsResolving(false);
                resolutionScreenshot.reset();
              }}
              onConfirmResolve={handleResolveConfirm}
              isSaving={isSavingResolve}
            />
          )}

          <ActionsBar
            isEditing={isEditing}
            isCreator={isCreator}
            canEdit={canEditIssue}
            canManageAccess={issue.canManageAccess}
            canResolve={canResolve}
            canReopen={canReopen}
            shareUrl={shareUrl}
            onCancelEdit={() => {
              setIsEditing(false);
              mainScreenshot.setScreenshot(null);
            }}
            onSave={handleSave}
            onEdit={() => setIsEditing(true)}
            onDeleteIssue={handleDeleteIssueClick}
            onToggleResolve={() => setIsResolving((v) => !v)}
            onReopen={handleReopen}
            onToggleCommentInput={() => setShowCommentInput((v) => !v)}
            onToggleManageAccess={() => setShowManageAccess((v) => !v)}
            isSavingEdit={isSavingEdit}
            isReopening={isReopening}
          />

          {showManageAccess && (
            <ManageAccessPanel
              classification={issue.classification}
              allowedRoles={issue.allowedRoles}
              sharedWith={issue.sharedWith}
              sharedWithDetails={issue.sharedWithDetails}
              orgMembers={accessOrgMembers}
              loadingOrgMembers={loadingAccessMembers}
              onCancel={() => setShowManageAccess(false)}
              onSave={handleSaveAccess}
            />
          )}

          {showCommentInput && (
            <AddCommentPanel
              organisationId={issueOrganisationId ?? ''}
              commentText={commentText}
              setCommentText={setCommentText}
              commentPreview={commentScreenshot.preview}
              onRemoveCommentScreenshot={() => commentScreenshot.reset()}
              commentFileInputRef={commentScreenshot.fileInputRef}
              onCommentFileUpload={commentScreenshot.handleFileUpload}
              onCommentPaste={commentScreenshot.handlePaste}
              onCommentDrop={commentScreenshot.handleDrop}
              onCommentDragOver={commentScreenshot.handleDragOver}
              onCommentDragLeave={commentScreenshot.handleDragLeave}
              commentIsDragging={commentScreenshot.isDragging}
              processingCommentScreenshot={commentScreenshot.processing}
              commentError={commentScreenshot.error}
              onCancelComment={() => {
                setShowCommentInput(false);
                setCommentText('');
                commentScreenshot.reset();
              }}
              onAddComment={handleAddComment}
              isSaving={isSavingComment}
            />
          )}
        </div>
      </div>

      <IssueSidebar created={issue.created} updated={issue.updated} />

      <ScreenshotModal
        selectedScreenshot={selectedScreenshot}
        onClose={() => setSelectedScreenshot(null)}
        onImageError={handleImageError}
      />
    </div>
  );
}