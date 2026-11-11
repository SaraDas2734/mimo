import { apiFetch, API } from '../auth/api'
import { usePopup, useErrorPopup } from './popupContext'
import { useEffect, useState } from 'react'
import { FileText, Presentation, FileImage, Trash2, Tag, Check, X, AlertCircle } from 'lucide-react'

type Material = {
  file_id: string
  filename: string
  size: number
  content_type: string
  uploaded_at: string
  category?: 'study' | 'pyq' | 'syllabus'
  topics?: string[]
  mapping_status?: string
  mapping_error?: string | null
}

type ModuleTopicInfo = {
  module_name: string
  topics: string[]
}

type MaterialsListProps = {
  subjectId: string
  refreshKey: number
  category?: 'study' | 'pyq' | 'syllabus'
  onChanged?: () => void
}



function MaterialsList({
  subjectId,
  refreshKey,
  category = 'study',
  onChanged,
}: MaterialsListProps) {
  const showPopup = usePopup()
  const [materials, setMaterials] = useState<Material[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  useErrorPopup(error, 'Could not load your files')
  const [materialToDelete, setMaterialToDelete] = useState<Material | null>(null)
  const [deleting, setDeleting] = useState(false)

  // Topic mapping modal state
  const [mappingMaterial, setMappingMaterial] = useState<Material | null>(null)
  const [syllabusModules, setSyllabusModules] = useState<ModuleTopicInfo[]>([])
  const [selectedTopics, setSelectedTopics] = useState<string[]>([])
  const [savingTopics, setSavingTopics] = useState(false)
  const [mappingError, setMappingError] = useState('')
  useErrorPopup(mappingError, 'Could not update topic mapping')

  useEffect(() => {
    async function fetchMaterials() {
      setLoading(true)
      setError('')

      try {
        const response = await apiFetch(
          `${API}/subjects/${subjectId}/materials?category=${category}`
        )

        if (!response.ok) {
          throw new Error('Failed to load materials')
        }

        const data = await response.json()
        setMaterials(data.materials || [])
      } catch {
        setError('Could not load uploaded files.')
      } finally {
        setLoading(false)
      }
    }

    fetchMaterials()
  }, [subjectId, refreshKey, category])

  // Backfill once on entry; poll only while a mapping job is actually pending.
  useEffect(() => {
    if (category === 'syllabus') return
    apiFetch(`${API}/subjects/${subjectId}/materials/auto-map-pending`, { method: 'POST' }).catch(() => {})
  }, [subjectId, category])

  const mappingPending = materials.some(material => ['pending', 'mapping'].includes(material.mapping_status || ''))
  useEffect(() => {
    if (category === 'syllabus' || !mappingPending) return
    let cancelled = false
    let timer: ReturnType<typeof window.setTimeout>
    const controller = new AbortController()
    async function refreshMapping() {
      try {
        if (!document.hidden) {
          const response = await apiFetch(`${API}/subjects/${subjectId}/materials?category=${category}`, { signal: controller.signal })
          if (response.ok) {
            const data = await response.json()
            if (cancelled) return
            setMaterials(data.materials || [])
            if (!(data.materials || []).some((material: Material) => ['pending', 'mapping'].includes(material.mapping_status || ''))) return
          }
        }
      } catch { /* preserve the list during a transient connection error */ }
      if (!cancelled) timer = window.setTimeout(refreshMapping, 5000)
    }
    timer = window.setTimeout(refreshMapping, 5000)
    return () => { cancelled = true; window.clearTimeout(timer); controller.abort() }
  }, [subjectId, category, mappingPending])

  // Fetch syllabus topics when mapping modal opens
  useEffect(() => {
    if (!mappingMaterial) return

    setSelectedTopics(mappingMaterial.topics || [])
    setMappingError('')

    apiFetch(`${API}/ai/syllabus/${subjectId}`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!data || !Array.isArray(data.modules)) {
          setSyllabusModules([])
          return
        }
        const parsed: ModuleTopicInfo[] = data.modules.map(
          (m: { name?: string; topics?: { name?: string }[] }) => ({
            module_name: m.name || 'Module',
            topics: (m.topics || []).map((t) => t.name || '').filter(Boolean),
          })
        )
        setSyllabusModules(parsed)
      })
      .catch(() => setSyllabusModules([]))
  }, [mappingMaterial, subjectId])

  async function handleDelete(material: Material) {
    if (deleting) return

    setDeleting(true)

    try {
      const response = await apiFetch(
        `${API}/subjects/${subjectId}/materials/${material.file_id}`,
        { method: 'DELETE' }
      )

      if (!response.ok) {
        throw new Error('Failed to delete material')
      }

      setMaterials((previous) =>
        previous.filter((item) => item.file_id !== material.file_id)
      )

      setMaterialToDelete(null)
      onChanged?.()
    } catch {
      showPopup({ title: 'Your file could not be deleted', message: 'The file has been kept. Please try again.', tone: 'error' })
    } finally {
      setDeleting(false)
    }
  }

  async function handleSaveTopics() {
    if (!mappingMaterial) return
    setSavingTopics(true)
    setMappingError('')

    try {
      const response = await apiFetch(
        `${API}/subjects/${subjectId}/materials/${mappingMaterial.file_id}/topics`,
        {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ topics: selectedTopics }),
        }
      )

      if (!response.ok) {
        throw new Error('Failed to save topics')
      }

      setMaterials((prev) =>
        prev.map((m) =>
          m.file_id === mappingMaterial.file_id
            ? { ...m, topics: selectedTopics }
            : m
        )
      )

      setMappingMaterial(null)
      onChanged?.()
    } catch (err) {
      setMappingError(err instanceof Error ? err.message : 'Save failed')
    } finally {
      setSavingTopics(false)
    }
  }

  async function openMaterial(fileId: string) {
    try {
      const response = await apiFetch(`${API}/subjects/${subjectId}/materials/${fileId}/file`)
      if (!response.ok) throw new Error('Could not open document')
      const url = URL.createObjectURL(await response.blob())
      const link = document.createElement('a')
      link.href = url; link.target = '_blank'; link.rel = 'noopener noreferrer'; link.click()
      window.setTimeout(() => URL.revokeObjectURL(url), 60000)
    } catch { setError('Could not open this document. Please retry.') }
  }

  function toggleTopic(topicName: string) {
    setSelectedTopics((prev) =>
      prev.includes(topicName)
        ? prev.filter((t) => t !== topicName)
        : [...prev, topicName]
    )
  }

  function getFileIcon(filename: string) {
    const extension = filename.split('.').pop()?.toLowerCase()

    if (extension === 'pptx') {
      return <Presentation size={22} />
    }

    if (['png', 'jpg', 'jpeg'].includes(extension || '')) {
      return <FileImage size={22} />
    }

    return <FileText size={22} />
  }

  function formatSize(bytes: number) {
    return `${(bytes / 1024).toFixed(1)} KB`
  }

  if (loading) return <p>Loading files...</p>
  if (error) return <p role="alert">{error}</p>

  if (materials.length === 0) {
    return (
      <div className="subject-materials-empty">
        <FileText size={34} />
        <h3>
          {category === 'syllabus'
            ? 'No syllabus uploaded yet'
            : category === 'pyq'
            ? 'No PYQs or assignments yet'
            : 'No study materials yet'}
        </h3>
        <p>Your uploaded files will appear here.</p>
      </div>
    )
  }

  const showTopicMapping = category === 'study' || category === 'pyq'

  return (
    <div className="materials-list">
      <h3>
        {category === 'syllabus'
          ? 'Syllabus'
          : category === 'pyq'
          ? 'PYQs & Assignments'
          : 'Study Materials'}{' '}
        Uploaded ({materials.length})
      </h3>

      {materials.map((material) => (
        <div className="material-card" key={material.file_id}>
          <div className="material-icon">{getFileIcon(material.filename)}</div>

          <div className="material-info">
            <h4>{material.filename}</h4>
            <p>
              {formatSize(material.size)} ·{' '}
              {new Date(material.uploaded_at).toLocaleDateString()}
            </p>

            {/* Display mapped topics */}
            {showTopicMapping && (
              <div className="material-topics-preview">
                {material.topics && material.topics.length > 0 ? (
                  material.topics.map((t, idx) => (
                    <span className="material-topic-tag" key={idx}>
                      {t}
                    </span>
                  ))
                ) : (
                  <span className="material-no-topics">
                    {material.mapping_status === 'mapping' ? 'Analyzing topics...'
                    : material.mapping_status === 'waiting_syllabus' ? 'Waiting for syllabus'
                    : material.mapping_status === 'failed' ? 'Auto mapping failed — Review Topics'
                    : material.mapping_status === 'needs_review' ? 'No confident match — Review Topics'
                    : 'No topics mapped'}
                  </span>
                )}
              </div>
            )}
          </div>

          {/* Action buttons */}
          <div className="material-actions">
            {showTopicMapping && (
              <button
                type="button"
                className="material-map-btn"
                onClick={() => setMappingMaterial(material)}
                title="Review or edit mapped syllabus topics"
              >
                <Tag size={15} />
                <span>Review Topics</span>
              </button>
            )}

            <button type="button" className="material-open-link" onClick={() => openMaterial(material.file_id)}>Open</button>

            <button
              type="button"
              className="material-delete-button"
              aria-label={`Delete ${material.filename}`}
              onClick={() => setMaterialToDelete(material)}
            >
              <Trash2 size={18} />
            </button>
          </div>
        </div>
      ))}

      {/* Delete Confirmation Modal */}
      {materialToDelete && (
        <div className="modal-overlay">
          <div
            className="delete-modal"
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="delete-material-title"
            aria-describedby="delete-material-description"
          >
            <div className="delete-modal-icon">
              <Trash2 size={22} />
            </div>

            <h3 id="delete-material-title">Delete material?</h3>

            <p id="delete-material-description">
              Are you sure you want to delete{' '}
              <strong>"{materialToDelete.filename}"</strong>? This action cannot
              be undone.
            </p>

            <div className="delete-modal-actions">
              <button
                type="button"
                className="modal-cancel-button"
                disabled={deleting}
                onClick={() => setMaterialToDelete(null)}
              >
                Cancel
              </button>

              <button
                type="button"
                className="modal-delete-button"
                disabled={deleting}
                onClick={() => handleDelete(materialToDelete)}
              >
                {deleting ? 'Deleting...' : 'Delete File'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Topic Mapping Modal */}
      {mappingMaterial && (
        <div className="modal-overlay">
          <div className="topic-mapping-modal" role="dialog" aria-modal="true">
            <div className="topic-mapping-header">
              <div>
                <h3>Map Syllabus Topics</h3>
                <p className="topic-mapping-filename">
                  Document: <strong>{mappingMaterial.filename}</strong>
                </p>
              </div>

              <button
                type="button"
                className="modal-close-btn"
                onClick={() => setMappingMaterial(null)}
                aria-label="Close modal"
              >
                <X size={18} />
              </button>
            </div>

            <p className="topic-mapping-hint" style={{ padding: '10px 16px' }}>
              Topics are mapped automatically after upload. You can correct them below.
            </p>

            {mappingError && (
              <div className="ai-error" style={{ margin: '12px 0' }}>
                <AlertCircle size={16} />
                <span>{mappingError}</span>
              </div>
            )}

            <div className="topic-mapping-body">
              {syllabusModules.length === 0 ? (
                <div className="topic-mapping-empty">
                  <p>
                    No syllabus topics found for this subject. Please extract or
                    add topics in the <strong>Syllabus</strong> section first.
                  </p>
                </div>
              ) : (
                syllabusModules.map((mod, mi) => (
                  <div className="topic-mapping-module" key={mi}>
                    <h5 className="topic-module-title">{mod.module_name}</h5>
                    {mod.topics.length === 0 ? (
                      <p className="topic-empty-hint">No topics in this module.</p>
                    ) : (
                      <div className="topic-checkboxes-grid">
                        {mod.topics.map((tName, ti) => {
                          const isSelected = selectedTopics.includes(tName)
                          return (
                            <label
                              key={ti}
                              className={`topic-checkbox-label ${
                                isSelected ? 'selected' : ''
                              }`}
                            >
                              <input
                                type="checkbox"
                                checked={isSelected}
                                onChange={() => toggleTopic(tName)}
                              />
                              <span className="topic-label-text">{tName}</span>
                            </label>
                          )
                        })}
                      </div>
                    )}
                  </div>
                ))
              )}
            </div>

            <div className="topic-mapping-footer">
              <span className="topic-count-summary">
                {selectedTopics.length} topic
                {selectedTopics.length === 1 ? '' : 's'} selected
              </span>

              <div className="topic-mapping-footer-actions">
                <button
                  type="button"
                  className="modal-cancel-button"
                  onClick={() => setMappingMaterial(null)}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  className="primary-button"
                  disabled={savingTopics}
                  onClick={handleSaveTopics}
                >
                  <Check size={16} />
                  {savingTopics ? 'Saving...' : 'Save Mappings'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

export default MaterialsList
