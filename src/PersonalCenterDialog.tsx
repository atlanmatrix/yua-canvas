import { useMemo, useState } from "react";
import {
  Briefcase,
  Building2,
  Mail,
  Pencil,
  Trash2,
  UserPlus,
  Users,
  X,
} from "./icons";
import {
  normalizeContacts,
  type ContactEntry,
} from "./contactsData";
import { t as tr } from "./i18n";
import { ModalBackdrop } from "./ModalBackdrop";

type ContactFormState = {
  id: string;
  organization: string;
  name: string;
  englishName: string;
  title: string;
  email: string;
  remark: string;
};

function emptyForm(): ContactFormState {
  return {
    id:
      typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
        ? `ct-${crypto.randomUUID().slice(0, 8)}`
        : `ct-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    organization: "",
    name: "",
    englishName: "",
    title: "",
    email: "",
    remark: "",
  };
}

function formFromEntry(entry: ContactEntry): ContactFormState {
  return {
    id: entry.id,
    organization: entry.organization || "",
    name: entry.name,
    englishName: entry.englishName || "",
    title: entry.title || "",
    email: entry.email || "",
    remark: entry.remark || "",
  };
}

export function PersonalCenterDialog({
  contacts,
  onChange,
  onClose,
}: {
  contacts: ContactEntry[];
  onChange: (next: ContactEntry[]) => void;
  onClose: () => void;
}) {
  const [query, setQuery] = useState("");
  const [editingMode, setEditingMode] = useState<"new" | string | null>(null);
  const [form, setForm] = useState<ContactFormState>(() => emptyForm());
  const [formError, setFormError] = useState("");

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return contacts;
    return contacts.filter((c) =>
      [c.name, c.englishName, c.organization, c.title, c.email, c.remark]
        .filter(Boolean)
        .some((v) => v!.toLowerCase().includes(q)),
    );
  }, [contacts, query]);

  const startNew = () => {
    setForm(emptyForm());
    setFormError("");
    setEditingMode("new");
  };

  const startEdit = (entry: ContactEntry) => {
    setForm(formFromEntry(entry));
    setFormError("");
    setEditingMode(entry.id);
  };

  const cancelForm = () => {
    setEditingMode(null);
    setFormError("");
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    const name = form.name.trim();
    if (!name) {
      setFormError(tr("请填写联系人姓名"));
      return;
    }
    const nextEntry: ContactEntry = {
      id: form.id,
      name,
      ...(form.organization.trim()
        ? { organization: form.organization.trim() }
        : {}),
      ...(form.englishName.trim()
        ? { englishName: form.englishName.trim() }
        : {}),
      ...(form.title.trim() ? { title: form.title.trim() } : {}),
      ...(form.email.trim() ? { email: form.email.trim() } : {}),
      ...(form.remark.trim() ? { remark: form.remark.trim() } : {}),
      updatedAt: Date.now(),
    };
    const nextList =
      editingMode === "new"
        ? normalizeContacts([...contacts, nextEntry])
        : normalizeContacts(
            contacts.map((c) => (c.id === editingMode ? nextEntry : c)),
          );
    onChange(nextList);
    setEditingMode(null);
    setFormError("");
  };

  const handleDelete = (id: string) => {
    onChange(contacts.filter((c) => c.id !== id));
    if (editingMode === id) {
      setEditingMode(null);
      setFormError("");
    }
  };

  return (
    <ModalBackdrop
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === "Escape") {
          e.preventDefault();
          if (editingMode !== null) cancelForm();
          else onClose();
        }
      }}
    >
      <div
        className="modal personal-center-modal"
        role="dialog"
        aria-modal="true"
        aria-label={tr("个人中心")}
        onPointerDown={(e) => e.stopPropagation()}
        onWheel={(e) => e.stopPropagation()}
      >
        <div className="modal-heading">
          <div className="personal-center-title-wrap">
            <Users size={18} aria-hidden="true" />
            <h2>{tr("个人中心")}</h2>
            <span className="personal-center-section-pill">{tr("通讯录")}</span>
          </div>
          <button type="button" aria-label={tr("关闭")} onClick={onClose}>
            <X size={18} />
          </button>
        </div>

        <div className="personal-center-toolbar">
          <input
            type="search"
            className="personal-center-search"
            aria-label={tr("搜索联系人")}
            placeholder={tr("搜索姓名、英文名、组织、邮箱...")}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <button
            type="button"
            className="personal-center-add-btn"
            onClick={startNew}
          >
            <UserPlus size={14} aria-hidden="true" />
            <span>{tr("新增联系人")}</span>
          </button>
        </div>

        <div className="personal-center-body">
          {editingMode !== null && (
            <form className="personal-center-form" onSubmit={handleSave}>
              <div className="personal-center-form-grid">
                <label className="personal-center-field">
                  <span>{tr("姓名")}</span>
                  <input
                    type="text"
                    aria-label={tr("姓名")}
                    placeholder={tr("请输入姓名")}
                    value={form.name}
                    autoFocus
                    onChange={(e) =>
                      setForm((prev) => ({ ...prev, name: e.target.value }))
                    }
                  />
                </label>
                <label className="personal-center-field">
                  <span>{tr("英文名")}</span>
                  <input
                    type="text"
                    aria-label={tr("英文名")}
                    placeholder={tr("请输入英文名")}
                    value={form.englishName}
                    onChange={(e) =>
                      setForm((prev) => ({
                        ...prev,
                        englishName: e.target.value,
                      }))
                    }
                  />
                </label>
                <label className="personal-center-field">
                  <span>{tr("组织")}</span>
                  <input
                    type="text"
                    aria-label={tr("组织")}
                    placeholder={tr("请输入组织")}
                    value={form.organization}
                    onChange={(e) =>
                      setForm((prev) => ({
                        ...prev,
                        organization: e.target.value,
                      }))
                    }
                  />
                </label>
                <label className="personal-center-field">
                  <span>{tr("职位")}</span>
                  <input
                    type="text"
                    aria-label={tr("职位")}
                    placeholder={tr("请输入职位")}
                    value={form.title}
                    onChange={(e) =>
                      setForm((prev) => ({ ...prev, title: e.target.value }))
                    }
                  />
                </label>
                <label className="personal-center-field is-full">
                  <span>{tr("邮箱")}</span>
                  <input
                    type="email"
                    aria-label={tr("邮箱")}
                    placeholder="name@example.com"
                    value={form.email}
                    onChange={(e) =>
                      setForm((prev) => ({ ...prev, email: e.target.value }))
                    }
                  />
                </label>
                <label className="personal-center-field is-full">
                  <span>{tr("备注")}</span>
                  <textarea
                    rows={2}
                    aria-label={tr("备注")}
                    placeholder={tr("请输入备注")}
                    value={form.remark}
                    onChange={(e) =>
                      setForm((prev) => ({ ...prev, remark: e.target.value }))
                    }
                  />
                </label>
              </div>
              {formError && (
                <p className="personal-center-form-error" role="alert">
                  {formError}
                </p>
              )}
              <div className="personal-center-form-actions">
                <button type="button" onClick={cancelForm}>
                  {tr("取消")}
                </button>
                <button type="submit" className="is-primary">
                  {tr("保存")}
                </button>
              </div>
            </form>
          )}

          <div className="personal-center-list" role="list" aria-label={tr("通讯录")}>
            {filtered.length === 0 ? (
              <p className="personal-center-empty">
                {contacts.length === 0
                  ? tr("暂无联系人，点击上方按钮新增")
                  : tr("未找到匹配的联系人")}
              </p>
            ) : (
              filtered.map((entry) => (
                <div
                  key={entry.id}
                  role="listitem"
                  className="personal-center-row"
                  data-contact-id={entry.id}
                >
                  <div className="personal-center-row-main">
                    <div className="personal-center-row-head">
                      <span className="personal-center-row-name">
                        {entry.name}
                      </span>
                      {entry.englishName && (
                        <span className="personal-center-row-en">
                          ({entry.englishName})
                        </span>
                      )}
                      {entry.title && (
                        <span className="personal-center-row-title">
                          <Briefcase size={11} aria-hidden="true" />
                          {" " + entry.title}
                        </span>
                      )}
                    </div>
                    {(entry.organization || entry.email) && (
                      <div className="personal-center-row-meta">
                        {entry.organization && (
                          <span>
                            <Building2 size={12} aria-hidden="true" />
                            {entry.organization}
                          </span>
                        )}
                        {entry.email && (
                          <span>
                            <Mail size={12} aria-hidden="true" />
                            {entry.email}
                          </span>
                        )}
                      </div>
                    )}
                    {entry.remark && (
                      <div className="personal-center-row-remark">
                        {entry.remark}
                      </div>
                    )}
                  </div>
                  <div className="personal-center-row-actions">
                    <button
                      type="button"
                      className="personal-center-icon-btn"
                      aria-label={tr("编辑 {0}", entry.name)}
                      title={tr("编辑")}
                      onClick={() => startEdit(entry)}
                    >
                      <Pencil size={14} />
                    </button>
                    <button
                      type="button"
                      className="personal-center-icon-btn is-danger"
                      aria-label={tr("删除 {0}", entry.name)}
                      title={tr("删除")}
                      onClick={() => handleDelete(entry.id)}
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </ModalBackdrop>
  );
}
