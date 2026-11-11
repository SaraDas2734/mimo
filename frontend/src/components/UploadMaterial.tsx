import { apiFetch, API } from '../auth/api'
import { usePopup } from './popupContext'
import { explainApiError } from '../apiErrors'

import { useState } from 'react'
import { Upload } from 'lucide-react'

type UploadMaterialProps = {
  subjectId: string
  category?: 'study' | 'pyq' | 'syllabus'
  onUploadSuccess: () => void
}

function UploadMaterial({
  subjectId,
  category = "study",
  onUploadSuccess
}: UploadMaterialProps) {
  const showPopup = usePopup()
  const [file, setFile] = useState<File | null>(null)
  const [uploading, setUploading] = useState(false)
  const [message, setMessage] = useState('')

  async function handleUpload() {
    if (!file) return

    setUploading(true)
    setMessage('')

    const formData = new FormData()
    formData.append('file', file)
    formData.append('category', category)

    try {
      const response = await apiFetch(
        `${API}/subjects/${subjectId}/materials`,
        {
          method: 'POST',
          body: formData,
        }
      )

      const result = await response.json()

      if (!response.ok) {
        throw new Error(
          typeof result.detail === 'string'
            ? result.detail
            : 'Upload failed'
        )
      }

      if (category === 'syllabus') {
        setMessage('Syllabus uploaded. Extracting topics and mapping existing files...')
        try {
          const extraction = await apiFetch(`${API}/ai/syllabus/${subjectId}/extract`, { method: 'POST' })
          if (!extraction.ok) throw new Error('Syllabus extraction needs review.')
          await apiFetch(`${API}/subjects/${subjectId}/materials/auto-map-pending`, { method: 'POST' })
          setMessage('Syllabus uploaded. Automatic topic mapping started.')
        } catch {
          setMessage('Syllabus uploaded, but automatic extraction needs review.')
          showPopup({ title: 'Your syllabus was uploaded', message: 'Automatic topic extraction could not finish. Open the syllabus section to review it or try extraction again. Your uploaded file has been kept.', tone: 'warning' })
        }
      } else {
        setMessage('File uploaded! Mimo is mapping its topics automatically.')
      }
      onUploadSuccess()
      setFile(null)
    } catch (error) {
      showPopup(explainApiError(error, 'Could not upload your file'))
      setMessage(
        error instanceof Error
          ? error.message
          : 'Something went wrong'
      )
    } finally {
      setUploading(false)
    }
  }

  return (
    <div className="upload-material">
      <h3>
  {category === 'syllabus'
    ? 'Upload Syllabus'
    : category === 'pyq'
    ? 'Upload PYQ / Assignment'
    : 'Upload Study Material'}
</h3>
      <p>
  {category === 'syllabus'
    ? 'Supported: PDF, DOCX, TXT (max 20 MB)'
    : 'Supported: PDF, PPTX, DOCX, PNG, JPG, TXT, MD (max 20 MB)'}
</p>
      <input
        type="file"
       accept={
  category === 'syllabus'
    ? '.pdf,.docx,.txt'
    : '.pdf,.pptx,.docx,.png,.jpg,.jpeg,.txt,.md'
}
        onChange={(event) =>
          setFile(event.target.files?.[0] ?? null)
        }
      />

      <button
        className="primary-button"
        disabled={!file || uploading}
        onClick={handleUpload}
      >
        <Upload size={18} />
        {uploading
  ? 'Uploading...'
  : category === 'syllabus'
  ? 'Upload Syllabus'
  : 'Upload Material'}
      </button>

      {message && <p role="status">{message}</p>}
    </div>
  )
}

export default UploadMaterial
